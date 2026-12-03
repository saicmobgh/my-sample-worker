(function () {
  "use strict";

  const form = document.getElementById("search-form");
  const province = document.getElementById("province");
  const city = document.getElementById("city");
  const customCity = document.getElementById("custom-city");
  const regionStatus = document.getElementById("region-status");
  const reloadRegions = document.getElementById("reload-regions");
  const keyword = document.getElementById("keyword");
  const button = document.getElementById("search-button");
  const status = document.getElementById("status");
  const section = document.getElementById("results-section");
  const heading = document.getElementById("results-heading");
  const results = document.getElementById("results");
  const pagination = document.getElementById("pagination");
  const previous = document.getElementById("previous-page");
  const next = document.getElementById("next-page");
  const pageLabel = document.getElementById("page-label");
  const pageSize = 20;
  const maxResults = 200;
  let amapPromise;
  const pluginPromises = {};
  let provinces = [];
  let regionNumber = 0;
  let searchNumber = 0;
  let lastQuery;
  let currentPage = 1;
  let busy = false;

  function withTimeout(promise) {
    return new Promise(function (resolve, reject) {
      const timer = setTimeout(function () {
        reject(new Error("查询超时，请检查网络后重试。"));
      }, 20000);
      promise.then(function (value) {
        clearTimeout(timer);
        resolve(value);
      }, function (error) {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function loadPlugin(name) {
    if (!amapPromise) {
      amapPromise = withTimeout(window.loadAmap("AMap.PlaceSearch,AMap.DistrictSearch,AMap.Autocomplete,AMap.Scale")).catch(function (error) {
        amapPromise = null;
        throw error;
      });
    }
    if (!pluginPromises[name]) {
      pluginPromises[name] = withTimeout(amapPromise.then(function () {
        return new Promise(function (resolve, reject) {
          window.AMap.plugin("AMap." + name, function () {
            if (typeof window.AMap[name] === "function") resolve();
            else reject(new Error("地图服务加载失败，请重试。"));
          });
        });
      })).catch(function (error) {
        pluginPromises[name] = null;
        throw error;
      });
    }
    return pluginPromises[name];
  }

  function setOptions(select, placeholder, districts) {
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = placeholder;
    select.replaceChildren(empty);
    (districts || []).forEach(function (district) {
      const option = document.createElement("option");
      option.value = select === province ? String(district.adcode) : district.name;
      option.textContent = district.name;
      select.append(option);
    });
    select.value = "";
    select.disabled = !districts || !districts.length;
  }

  async function findDistricts(name, level) {
    await loadPlugin("DistrictSearch");
    return withTimeout(new Promise(function (resolve, reject) {
      const search = new window.AMap.DistrictSearch({ level: level, subdistrict: 1, extensions: "base" });
      search.search(name, function (queryStatus, response) {
        const districts = response && response.districtList && response.districtList[0] && response.districtList[0].districtList;
        if (queryStatus === "complete" && Array.isArray(districts) && districts.length) {
          resolve(districts.slice().sort(function (a, b) { return a.name.localeCompare(b.name, "zh-CN"); }));
        } else {
          reject(new Error("省市列表加载失败，请重试或直接输入城市名称。"));
        }
      });
    }));
  }

  async function loadProvinces() {
    const currentRegion = ++regionNumber;
    setOptions(province, "正在加载省份…");
    setOptions(city, "请先选择省份");
    reloadRegions.hidden = true;
    regionStatus.textContent = "正在加载省市选项，也可直接输入城市名称。";
    try {
      const districts = await findDistricts("中国", "country");
      if (currentRegion !== regionNumber) return;
      provinces = districts;
      setOptions(province, "请选择省份 / 直辖市", provinces);
      regionStatus.textContent = "选择省份后，可选择对应城市。";
    } catch (error) {
      if (currentRegion !== regionNumber) return;
      setOptions(province, "省份加载失败");
      regionStatus.textContent = error.message + " 可直接输入城市名称进行搜索。";
      reloadRegions.hidden = false;
    }
  }

  async function loadCities() {
    const currentRegion = ++regionNumber;
    const selectedProvince = provinces.find(function (item) { return String(item.adcode) === province.value; });
    setOptions(city, "请先选择省份");
    reloadRegions.hidden = true;
    if (!selectedProvince) {
      regionStatus.textContent = "请选择省份，或直接输入城市名称。";
      return;
    }
    if (/^(北京市|天津市|上海市|重庆市|香港特别行政区|澳门特别行政区)$/.test(selectedProvince.name)) {
      setOptions(city, "请选择城市", [selectedProvince]);
      city.value = selectedProvince.name;
      regionStatus.textContent = "已选择“" + selectedProvince.name + "”。";
      return;
    }
    setOptions(city, "正在加载城市…");
    regionStatus.textContent = "正在加载“" + selectedProvince.name + "”的城市…";
    try {
      const districts = await findDistricts(String(selectedProvince.adcode), "province");
      if (currentRegion !== regionNumber) return;
      setOptions(city, "请选择城市", districts);
      regionStatus.textContent = "请选择“" + selectedProvince.name + "”内的城市，或直接输入城市名称。";
    } catch (error) {
      if (currentRegion !== regionNumber) return;
      setOptions(city, "城市加载失败");
      regionStatus.textContent = error.message + " 可直接输入城市名称进行搜索。";
      reloadRegions.hidden = false;
    }
  }

  function findPois(query, page) {
    return withTimeout(new Promise(function (resolve, reject) {
      const search = new window.AMap.PlaceSearch({
        city: query.city,
        citylimit: true,
        children: 1,
        pageSize: pageSize,
        pageIndex: page,
        extensions: "all"
      });
      search.search(query.keyword, function (queryStatus, response) {
        if (queryStatus === "no_data") {
          resolve({ pois: [], count: 0 });
        } else if (queryStatus === "complete" && response && response.poiList && Array.isArray(response.poiList.pois)) {
          resolve(response.poiList);
        } else {
          const info = typeof response === "string" ? response : response && response.info;
          reject(new Error(info && info !== "OK" ? info : "地点搜索失败，请稍后重试。"));
        }
      });
    }));
  }

  async function findTips(query) {
    await loadPlugin("Autocomplete");
    return withTimeout(new Promise(function (resolve, reject) {
      const autocomplete = new window.AMap.Autocomplete({
        city: query.city,
        citylimit: true,
        datatype: "poi"
      });
      autocomplete.search(query.keyword, function (queryStatus, response) {
        if (queryStatus === "no_data") resolve([]);
        else if (queryStatus === "complete" && response && Array.isArray(response.tips)) {
          resolve(response.tips.filter(function (tip) {
            return tip && /^[A-Za-z0-9_-]{1,64}$/.test(String(tip.id || "")) && display(tip.name);
          }));
        } else reject(new Error("地点提示查询失败。"));
      });
    }));
  }

  function mergePois(pois, tips, keyword) {
    const seen = new Set();
    const merged = [];
    const normalized = function (value) {
      return display(value).replace(/[\s（）()【】\[\]·\-—]/g, "").toLowerCase();
    };
    const target = normalized(keyword);
    const rankedTips = tips.slice().sort(function (a, b) {
      return Number(normalized(b.name) === target) - Number(normalized(a.name) === target);
    });
    const add = function (poi) {
      if (!poi) return;
      const id = display(poi.id);
      if (id && seen.has(id)) return;
      if (id) seen.add(id);
      merged.push(poi);
    };
    pois.forEach(add);
    rankedTips.forEach(add);
    return merged;
  }

  function display(value) {
    if (value === undefined || value === null) return "";
    if (Array.isArray(value)) return value.map(display).filter(Boolean).join("、");
    if (typeof value === "object") return "";
    return String(value).trim();
  }

  function coordinates(location) {
    if (location && typeof location.getLng === "function" && typeof location.getLat === "function") {
      location = [location.getLng(), location.getLat()];
    } else if (typeof location === "string") {
      location = location.split(",");
    } else if (location && !Array.isArray(location)) {
      location = [location.lng, location.lat];
    }
    if (!Array.isArray(location) || location.length !== 2 || location.some(function (value) { return value === null || value === undefined || String(value).trim() === ""; })) return "";
    const lng = Number(location[0]);
    const lat = Number(location[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return "";
    return lng + "," + lat;
  }

  function addField(fields, label, value) {
    const term = document.createElement("dt");
    term.textContent = label;
    const definition = document.createElement("dd");
    definition.textContent = value || "暂无信息";
    fields.append(term, definition);
  }

  function addDetailField(fields, label, value) {
    const text = display(value);
    if (text) addField(fields, label, text);
  }

  function detailJson(value) {
    const seen = new WeakSet();
    return JSON.stringify(value, function (_key, entry) {
      if (entry && typeof entry.getLng === "function" && typeof entry.getLat === "function") {
        return coordinates(entry.location || entry);
      }
      if (entry && typeof entry === "object") {
        if (seen.has(entry)) return "[循环引用]";
        seen.add(entry);
      }
      return entry;
    }, 2);
  }

  function renderPoiCard(card, poi, cityName) {
    const title = document.createElement("h3");
    title.textContent = display(poi.name) || "未命名地点";
    const fields = document.createElement("dl");
    fields.className = "fields";
    addField(fields, "POI ID", display(poi.id));
    addField(fields, "地址", [display(poi.pname), display(poi.cityname), display(poi.adname || poi.district), display(poi.address)].filter(function (value, index, values) { return value && values.indexOf(value) === index; }).join(" "));
    addField(fields, "分类", display(poi.type));
    addField(fields, "经纬度", coordinates(poi.location));
    addField(fields, "电话", display(poi.tel || poi.business && poi.business.tel));
    addDetailField(fields, "类型编码", poi.typecode);
    addDetailField(fields, "网址", poi.website);
    addDetailField(fields, "邮编", poi.postcode);
    addDetailField(fields, "导航入口经纬度", coordinates(poi.entr_location || poi.navi && poi.navi.entr_location));
    addDetailField(fields, "导航出口经纬度", coordinates(poi.exit_location || poi.navi && poi.navi.exit_location));
    addDetailField(fields, "营业时间", poi.business && (poi.business.opentime_today || poi.business.opentime_week) || poi.open_time);
    addDetailField(fields, "评分", poi.business && poi.business.rating || poi.biz_ext && poi.biz_ext.rating);
    addDetailField(fields, "人均消费", poi.business && poi.business.cost || poi.biz_ext && poi.biz_ext.cost);
    addDetailField(fields, "导航引导点 ID", poi.navi && poi.navi.navi_poiid);
    const raw = document.createElement("details");
    raw.className = "card raw-data";
    const summary = document.createElement("summary");
    summary.textContent = "查看查询结果数据";
    const pre = document.createElement("pre");
    pre.textContent = detailJson(poi);
    raw.append(summary, pre);
    card.replaceChildren(title, fields, raw);
    if (display(poi.id)) {
      const link = document.createElement("a");
      link.className = "detail-link";
      link.href = "/poi-search.html?id=" + encodeURIComponent(poi.id)
        + "&name=" + encodeURIComponent(display(poi.name))
        + "&city=" + encodeURIComponent(cityName);
      link.textContent = "单独查看 / 分享此 POI";
      card.append(link);
    }
  }

  function renderPois(pois, cityName) {
    return pois.map(function (poi) {
      const card = document.createElement("article");
      card.className = "card poi-card";
      renderPoiCard(card, poi, cityName);
      results.append(card);
      return { card: card, poi: poi, cityName: cityName };
    });
  }

  function findDetails(id) {
    return withTimeout(new Promise(function (resolve, reject) {
      try {
        const search = new window.AMap.PlaceSearch({ extensions: "all" });
        search.getDetails(id, function (queryStatus, response) {
          const pois = response && response.poiList && response.poiList.pois;
          if (queryStatus === "complete" && Array.isArray(pois)) {
            resolve(pois.find(function (poi) { return poi.id === id; }) || null);
          } else if (queryStatus === "no_data") {
            resolve(null);
          } else {
            reject(new Error("地点详情查询失败。"));
          }
        });
      } catch (error) {
        reject(error);
      }
    }));
  }

  async function enrichPois(entries, currentSearch) {
    let index = 0;
    async function worker() {
      while (index < entries.length && currentSearch === searchNumber) {
        const entry = entries[index++];
        const id = display(entry.poi.id);
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue;
        try {
          const detail = await findDetails(id);
          if (currentSearch === searchNumber && detail) {
            renderPoiCard(entry.card, Object.assign({}, entry.poi, detail), entry.cityName);
          }
        } catch (_) {
          // Search data stays visible when an individual detail lookup fails.
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker));
  }

  function setBusy(value) {
    busy = value;
    button.disabled = value;
    button.textContent = value ? "查询中…" : "搜索 POI";
    section.setAttribute("aria-busy", String(value));
  }

  function showSearchStatus(total, page, count, pending) {
    status.textContent = total
      ? "查询成功，本页 " + total + " 个地点（含相关子地点）。经纬度按经度、纬度显示。"
      : pending ? "正在查询相关地点…"
        : page === 1 ? "未找到匹配的地点，请尝试其他关键词。" : "这一页没有更多地点，请返回上一页。";
    if (pending && total) status.textContent += " 正在补充相关地点…";
    if (count > maxResults) status.textContent += " 主地点最多可查看前 200 条，请细化关键词缩小范围。";
  }

  async function supplementTips(query, pois, currentSearch, count) {
    try {
      const tips = await findTips(query);
      if (currentSearch !== searchNumber) return;
      const ids = new Set(pois.map(function (poi) { return display(poi.id); }));
      const additions = mergePois([], tips, query.keyword).filter(function (tip) { return !ids.has(display(tip.id)); });
      const entries = renderPois(additions, query.city);
      section.hidden = !pois.length && !additions.length;
      showSearchStatus(pois.length + additions.length, 1, count, false);
      void enrichPois(entries, currentSearch);
    } catch (_) {
      if (currentSearch !== searchNumber) return;
      showSearchStatus(pois.length, 1, count, false);
      status.textContent += " 相关地点提示暂时无法查询，可重试。";
    }
  }

  async function search(query, page) {
    const currentSearch = ++searchNumber;
    results.replaceChildren();
    section.hidden = true;
    pagination.hidden = true;
    status.classList.remove("error");
    if (!query.city || query.city.length > 40 || !query.keyword || query.keyword.length > 80) {
      status.textContent = !query.city ? "请选择省市或输入城市名称。" : query.city.length > 40 ? "城市名称不能超过 40 个字符。" : !query.keyword ? "请输入地点关键词。" : "关键词不能超过 80 个字符。";
      status.classList.add("error");
      setBusy(false);
      (!query.city ? (!province.disabled && !province.value ? province : !city.disabled ? city : customCity) : query.city.length > 40 ? customCity : keyword).focus();
      return;
    }
    setBusy(true);
    status.textContent = "正在查询“" + query.city + "”的“" + query.keyword + "”…";
    try {
      await loadPlugin("PlaceSearch");
      if (currentSearch !== searchNumber) return;
      const list = await findPois(query, page);
      if (currentSearch !== searchNumber) return;
      lastQuery = query;
      currentPage = page;
      const originalPois = list.pois.reduce(function (all, poi) {
        all.push(poi);
        const children = Array.isArray(poi.children) ? poi.children : poi.children && poi.children.pois;
        if (Array.isArray(children)) {
          children.forEach(function (child) { all.push(child); });
        }
        return all;
      }, []);
      const pois = mergePois(originalPois, [], query.keyword);
      const entries = renderPois(pois, query.city);
      section.hidden = !pois.length;
      heading.textContent = query.city + " · “" + query.keyword + "”";
      const count = Number(list.count);
      const totalPages = Number.isFinite(count) && count > 0
        ? Math.ceil(Math.min(count, maxResults) / pageSize)
        : (list.pois.length === pageSize ? page + 1 : page);
      previous.disabled = page <= 1;
      next.disabled = !list.pois.length || page >= Math.min(totalPages, maxResults / pageSize);
      pageLabel.textContent = "第 " + page + " 页";
      pagination.hidden = page <= 1 && next.disabled;
      showSearchStatus(pois.length, page, count, page === 1);
      void enrichPois(entries, currentSearch);
      if (page === 1) void supplementTips(query, pois, currentSearch, count);
    } catch (error) {
      if (currentSearch !== searchNumber) return;
      results.replaceChildren();
      section.hidden = true;
      pagination.hidden = true;
      status.classList.add("error");
      status.textContent = "查询失败：" + error.message;
    } finally {
      if (currentSearch === searchNumber) setBusy(false);
    }
  }

  province.addEventListener("change", loadCities);
  reloadRegions.addEventListener("click", function () {
    if (province.value) loadCities();
    else loadProvinces();
  });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    search({ city: customCity.value.trim() || city.value, keyword: keyword.value.trim() }, 1);
  });
  previous.addEventListener("click", function () {
    if (!busy && lastQuery && currentPage > 1) search(lastQuery, currentPage - 1);
  });
  next.addEventListener("click", function () {
    if (!busy && lastQuery && !next.disabled) search(lastQuery, currentPage + 1);
  });
  loadProvinces();
})();
