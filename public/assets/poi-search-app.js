(function () {
  "use strict";

  const form = document.getElementById("search-form");
  const city = document.getElementById("city");
  const customCityField = document.getElementById("custom-city-field");
  const customCity = document.getElementById("custom-city");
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
  let pluginPromise;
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

  function loadSearchPlugin() {
    if (!pluginPromise) {
      pluginPromise = withTimeout(window.loadAmap("AMap.PlaceSearch").then(function () {
        return new Promise(function (resolve, reject) {
          window.AMap.plugin("AMap.PlaceSearch", function () {
            if (typeof window.AMap.PlaceSearch === "function") resolve();
            else reject(new Error("地点搜索服务加载失败，请重试。"));
          });
        });
      })).catch(function (error) {
        pluginPromise = null;
        throw error;
      });
    }
    return pluginPromise;
  }

  function findPois(query, page) {
    return withTimeout(new Promise(function (resolve, reject) {
      const search = new window.AMap.PlaceSearch({
        city: query.city,
        citylimit: true,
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

  function renderPois(pois) {
    results.replaceChildren();
    pois.forEach(function (poi) {
      const card = document.createElement("article");
      card.className = "card poi-card";
      const title = document.createElement("h3");
      title.textContent = display(poi.name) || "未命名地点";
      const fields = document.createElement("dl");
      fields.className = "fields";
      addField(fields, "POI ID", display(poi.id));
      addField(fields, "地址", [display(poi.pname), display(poi.cityname), display(poi.adname), display(poi.address)].filter(function (value, index, values) { return value && values.indexOf(value) === index; }).join(" "));
      addField(fields, "分类", display(poi.type));
      addField(fields, "经纬度", coordinates(poi.location));
      addField(fields, "电话", display(poi.tel || poi.business && poi.business.tel));
      card.append(title, fields);
      if (display(poi.id)) {
        const link = document.createElement("a");
        link.className = "detail-link";
        link.href = "/poi.html?id=" + encodeURIComponent(poi.id);
        link.textContent = "查看 POI 详情 →";
        card.append(link);
      }
      results.append(card);
    });
  }

  function setBusy(value) {
    busy = value;
    button.disabled = value;
    button.textContent = value ? "查询中…" : "搜索 POI";
    section.setAttribute("aria-busy", String(value));
  }

  async function search(query, page) {
    const currentSearch = ++searchNumber;
    results.replaceChildren();
    section.hidden = true;
    pagination.hidden = true;
    status.classList.remove("error");
    if (!query.city || !query.keyword || query.keyword.length > 80) {
      status.textContent = !query.city ? "请选择或输入城市。" : !query.keyword ? "请输入地点关键词。" : "关键词不能超过 80 个字符。";
      status.classList.add("error");
      setBusy(false);
      (!query.city ? (city.value === "other" ? customCity : city) : keyword).focus();
      return;
    }
    setBusy(true);
    status.textContent = "正在查询“" + query.city + "”的“" + query.keyword + "”…";
    try {
      await loadSearchPlugin();
      if (currentSearch !== searchNumber) return;
      const list = await findPois(query, page);
      if (currentSearch !== searchNumber) return;
      lastQuery = query;
      currentPage = page;
      const pois = list.pois;
      if (!pois.length) {
        status.textContent = page === 1 ? "未找到匹配的地点，请尝试其他关键词。" : "这一页没有更多地点，请返回上一页。";
      } else {
        renderPois(pois);
        section.hidden = false;
        heading.textContent = query.city + " · “" + query.keyword + "”";
        status.textContent = "查询成功，本页 " + pois.length + " 个地点。经纬度按经度、纬度显示。";
      }
      const count = Number(list.count);
      const totalPages = Number.isFinite(count) && count > 0
        ? Math.ceil(Math.min(count, maxResults) / pageSize)
        : (pois.length === pageSize ? page + 1 : page);
      previous.disabled = page <= 1;
      next.disabled = !pois.length || page >= Math.min(totalPages, maxResults / pageSize);
      pageLabel.textContent = "第 " + page + " 页";
      pagination.hidden = page <= 1 && next.disabled;
      if (count > maxResults) status.textContent += " 最多可查看前 200 条，请细化关键词缩小范围。";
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

  city.addEventListener("change", function () {
    customCityField.hidden = city.value !== "other";
    if (!customCityField.hidden) customCity.focus();
  });
  form.addEventListener("submit", function (event) {
    event.preventDefault();
    search({ city: city.value === "other" ? customCity.value.trim() : city.value, keyword: keyword.value.trim() }, 1);
  });
  previous.addEventListener("click", function () {
    if (!busy && lastQuery && currentPage > 1) search(lastQuery, currentPage - 1);
  });
  next.addEventListener("click", function () {
    if (!busy && lastQuery && !next.disabled) search(lastQuery, currentPage + 1);
  });
})();
