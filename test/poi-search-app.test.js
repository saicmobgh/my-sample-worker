const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../public/assets/poi-search-app.js"), "utf8");
const tick = () => new Promise(setImmediate);

const provinces = [
  { name: "北京市", adcode: "110000" },
  { name: "广东省", adcode: "440000" },
  { name: "浙江省", adcode: "330000" }
];
const cities = {
  "440000": [{ name: "广州市", adcode: "440100" }, { name: "珠海市", adcode: "440400" }],
  "330000": [{ name: "杭州市", adcode: "330100" }]
};

function openPage(respond, loadPlugin, respondDistrict, respondTip, respondDetails) {
  const elements = new Map();
  const calls = [];
  const districtCalls = [];
  const detailCalls = [];
  const tipCalls = [];
  const plugins = [];
  const timers = new Set();
  function element() {
    const listeners = {};
    const classes = new Set();
    return {
      value: "", hidden: false, disabled: false, textContent: "", children: [], attributes: {},
      classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
      addEventListener(name, handler) { listeners[name] = handler; },
      fire(name) { if (listeners[name]) listeners[name]({ preventDefault() {} }); },
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute(name, value) { this.attributes[name] = value; },
      focus() { this.focused = true; }
    };
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element
  };
  let pluginLoads = 0;
  const window = {
    loadAmap: async () => { pluginLoads++; if (loadPlugin) await loadPlugin(pluginLoads); },
    AMap: {
      plugin(_name, callback) { callback(); },
      DistrictSearch: class {
        constructor(options) { this.options = options; }
        search(name, callback) {
          districtCalls.push({ name, options: this.options, callback });
          if (respondDistrict) respondDistrict(callback, name, districtCalls.length);
          else callback("complete", { districtList: [{ districtList: name === "中国" ? provinces : cities[name] || [] }] });
        }
      },
      PlaceSearch: class {
        constructor(options) { this.options = options; }
        search(keyword, callback) {
          calls.push({ keyword, options: this.options, callback });
          if (respond) respond(callback, calls.length);
        }
        getDetails(id, callback) {
          detailCalls.push(id);
          if (respondDetails) respondDetails(callback, id);
          else callback("no_data", {});
        }
      },
      Autocomplete: class {
        constructor(options) { this.options = options; }
        search(keyword, callback) {
          tipCalls.push({ keyword, options: this.options });
          if (respondTip) respondTip(callback, keyword, this.options);
          else callback("no_data", {});
        }
      }
    }
  };
  window.AMap.plugin = (name, callback) => { plugins.push(name); callback(); };
  vm.runInNewContext(script, {
    document, window,
    setTimeout(callback) { timers.add(callback); return callback; },
    clearTimeout(callback) { timers.delete(callback); }
  });
  const get = id => elements.get(id);
  function submit(city = "北京市", keyword = "咖啡店") {
    get("city").value = city;
    get("keyword").value = keyword;
    get("search-form").fire("submit");
    return tick();
  }
  return { get, calls, detailCalls, tipCalls, districtCalls, plugins, submit, timers, pluginLoads: () => pluginLoads };
}

const poi = {
  id: "B123", name: "测试咖啡", pname: "北京市", cityname: "北京市", adname: "海淀区",
  address: "测试路 1 号", type: "餐饮服务;咖啡厅", tel: "010-12345678",
  location: { getLng: () => 116.3, getLat: () => 39.9 }
};

test("province selection loads its cities and clears the previous city", async () => {
  const page = openPage(callback => callback("no_data", {}));
  await tick();
  assert.equal(page.get("province").disabled, false);
  assert.equal(page.get("city").disabled, true);
  assert.deepEqual(page.get("province").children.map(option => option.value), ["", "110000", "440000", "330000"]);
  page.get("province").value = "440000";
  page.get("province").fire("change");
  assert.equal(page.get("city").disabled, true);
  await tick();
  assert.deepEqual(page.get("city").children.map(option => option.value), ["", "广州市", "珠海市"]);
  assert.equal(page.districtCalls[1].name, "440000");
  assert.equal(page.districtCalls[1].options.level, "province");
  assert.equal(page.districtCalls[1].options.subdistrict, 1);
  await page.submit("珠海市");
  assert.equal(page.calls[0].options.city, "珠海市");
  page.get("province").value = "330000";
  page.get("province").fire("change");
  assert.equal(page.get("city").value, "");
  await tick();
  assert.deepEqual(page.get("city").children.map(option => option.value), ["", "杭州市"]);
  await page.submit("");
  assert.equal(page.calls.length, 1);
  assert.equal(page.get("city").focused, true);
  page.get("province").value = "";
  page.get("province").fire("change");
  assert.equal(page.get("city").disabled, true);
});

test("municipalities are selected as cities without loading their districts", async () => {
  const page = openPage(callback => callback("no_data", {}));
  await tick();
  page.get("province").value = "110000";
  page.get("province").fire("change");
  assert.equal(page.get("city").value, "北京市");
  assert.equal(page.get("city").disabled, false);
  page.get("keyword").value = "公园";
  page.get("search-form").fire("submit");
  await tick();
  assert.equal(page.calls[0].options.city, "北京市");
  assert.equal(page.districtCalls.length, 1);
  assert.equal(page.pluginLoads(), 1);
});

test("typing a city needs no province and takes priority over dropdown selection", async () => {
  const page = openPage(callback => callback("no_data", {}));
  page.get("custom-city").value = " 珠海市 ";
  await page.submit("");
  assert.equal(page.calls[0].options.city, "珠海市");
  await page.submit("北京市");
  assert.equal(page.calls[1].options.city, "珠海市");
  page.get("custom-city").value = "   ";
  await page.submit("北京市");
  assert.equal(page.calls[2].options.city, "北京市");
  page.get("custom-city").value = "城".repeat(41);
  await page.submit("北京市");
  assert.equal(page.calls.length, 3);
  assert.match(page.get("status").textContent, /城市名称不能超过/);
  assert.equal(page.get("custom-city").focused, true);
});

test("late city responses cannot overwrite a newer province or municipality", async () => {
  const page = openPage(null, null, (callback, name) => {
    if (name === "中国") callback("complete", { districtList: [{ districtList: provinces }] });
  });
  await tick();
  page.get("province").value = "440000";
  page.get("province").fire("change");
  await tick();
  page.get("province").value = "330000";
  page.get("province").fire("change");
  await tick();
  page.districtCalls[2].callback("complete", { districtList: [{ districtList: cities["330000"] }] });
  await tick();
  page.districtCalls[1].callback("complete", { districtList: [{ districtList: cities["440000"] }] });
  await tick();
  assert.deepEqual(page.get("city").children.map(option => option.value), ["", "杭州市"]);
  page.get("province").value = "440000";
  page.get("province").fire("change");
  await tick();
  page.get("province").value = "110000";
  page.get("province").fire("change");
  page.districtCalls[3].callback("error", {});
  await tick();
  assert.equal(page.get("city").value, "北京市");
  assert.equal(page.get("reload-regions").hidden, true);
});

test("province and city failures allow retry while typed city searches remain available", async () => {
  const attempts = {};
  const page = openPage(callback => callback("no_data", {}), null, (callback, name) => {
    attempts[name] = (attempts[name] || 0) + 1;
    if (attempts[name] === 1) callback("error", {});
    else callback("complete", { districtList: [{ districtList: name === "中国" ? provinces : cities[name] }] });
  });
  await tick();
  assert.equal(page.get("reload-regions").hidden, false);
  assert.equal(page.get("province").disabled, true);
  page.get("custom-city").value = "珠海市";
  await page.submit("");
  assert.equal(page.calls[0].options.city, "珠海市");
  page.get("reload-regions").fire("click");
  await tick();
  assert.equal(page.get("province").disabled, false);
  page.get("province").value = "440000";
  page.get("province").fire("change");
  await tick();
  assert.equal(page.get("city").disabled, true);
  assert.equal(page.get("reload-regions").hidden, false);
  page.get("reload-regions").fire("click");
  await tick();
  assert.equal(page.get("city").disabled, false);
  assert.equal(page.get("reload-regions").hidden, true);
  assert.equal(page.get("custom-city").value, "珠海市");
  assert.equal(page.timers.size, 0);
});

test("requires city and keyword before loading the POI search plugin", async () => {
  const page = openPage();
  await page.submit("", "咖啡");
  assert.match(page.get("status").textContent, /请选择省市或输入城市名称/);
  assert.equal(page.get("custom-city").focused, true);
  await page.submit("北京市", "   ");
  assert.match(page.get("status").textContent, /请输入地点关键词/);
  assert.equal(page.plugins.includes("AMap.PlaceSearch"), false);
  assert.equal(page.calls.length, 0);
  assert.equal(page.get("search-button").disabled, false);
});

test("search strictly limits results to the selected city and renders details safely", async () => {
  const page = openPage(callback => callback("complete", { poiList: { pois: [poi], count: 1 } }));
  await page.submit("北京市", "  咖啡店  ");
  assert.equal(page.calls[0].options.city, "北京市");
  assert.equal(page.calls[0].options.citylimit, true);
  assert.equal(page.calls[0].options.children, 1);
  assert.equal(page.calls[0].options.pageSize, 20);
  assert.equal(page.calls[0].options.pageIndex, 1);
  assert.equal(page.calls[0].keyword, "咖啡店");
  const card = page.get("results").children[0];
  const fields = card.children[1].children;
  assert.equal(card.children[0].textContent, poi.name);
  assert.equal(fields[3].textContent, "北京市 海淀区 测试路 1 号");
  assert.equal(fields[7].textContent, "116.3,39.9");
  assert.equal(fields[9].textContent, poi.tel);
  assert.equal(card.children[3].href, "/poi-search.html?id=B123&name=%E6%B5%8B%E8%AF%95%E5%92%96%E5%95%A1&city=%E5%8C%97%E4%BA%AC%E5%B8%82");
  assert.equal(card.children[2].children[1].textContent.includes("测试咖啡"), true);
  assert.equal(page.get("results-section").hidden, false);
  assert.equal(page.get("pagination").hidden, true);
  assert.equal(page.timers.size, 0);
});

test("custom cities and provider text are rendered as text with encoded detail URLs", async () => {
  const unsafe = { id: "B&x=1", name: "<img src=x onerror=alert(1)>", location: ",", address: [] };
  const page = openPage(callback => callback("complete", { poiList: { pois: [unsafe], count: 1 } }));
  page.get("custom-city").value = " 珠海市 ";
  await page.submit("");
  assert.equal(page.calls[0].options.city, "珠海市");
  const card = page.get("results").children[0];
  assert.equal(card.children[0].textContent, unsafe.name);
  assert.match(card.children[3].href, /^\/poi-search\.html\?id=B%26x%3D1&name=/);
  assert.equal(card.children[1].children[7].textContent, "暂无信息");
});

test("pagination keeps the submitted query when form fields change", async () => {
  const page = openPage(callback => callback("complete", { poiList: { pois: [poi], count: 45 } }));
  await page.submit();
  assert.equal(page.get("next-page").disabled, false);
  assert.equal(page.get("previous-page").disabled, true);
  page.get("city").value = "上海市";
  page.get("keyword").value = "医院";
  page.get("next-page").fire("click");
  await tick();
  assert.equal(page.calls[1].options.pageIndex, 2);
  assert.equal(page.calls[1].options.city, "北京市");
  assert.equal(page.calls[1].keyword, "咖啡店");
  page.get("next-page").fire("click");
  await tick();
  assert.equal(page.get("page-label").textContent, "第 3 页");
  assert.equal(page.get("next-page").disabled, true);
  page.get("previous-page").fire("click");
  await tick();
  assert.equal(page.calls[3].options.pageIndex, 2);
  assert.equal(page.pluginLoads(), 1);
  await page.submit("上海市", "医院");
  assert.equal(page.calls[4].options.pageIndex, 1);
});

test("empty pages retain a way back and a new empty search clears old results", async () => {
  const page = openPage((callback, number) => number === 1
    ? callback("complete", { poiList: { pois: [poi], count: 40 } })
    : callback("no_data", {}));
  await page.submit();
  page.get("next-page").fire("click");
  await tick();
  assert.match(page.get("status").textContent, /没有更多地点/);
  assert.equal(page.get("pagination").hidden, false);
  assert.equal(page.get("previous-page").disabled, false);
  assert.equal(page.get("next-page").disabled, true);
  assert.equal(page.get("results").children.length, 0);
  await page.submit("北京市", "不存在的地点");
  assert.match(page.get("status").textContent, /未找到匹配/);
  assert.equal(page.get("results-section").hidden, true);
});

test("service errors, timeouts and configuration errors allow retry", async () => {
  const page = openPage((callback, number) => {
    if (number === 1) callback("error", { info: "INVALID_USER_KEY" });
  }, number => { if (number === 1) throw new Error("请配置地图 Key"); });
  await page.submit();
  assert.match(page.get("status").textContent, /请配置地图 Key/);
  await page.submit();
  assert.match(page.get("status").textContent, /INVALID_USER_KEY/);
  assert.equal(page.get("search-button").disabled, false);
  await page.submit();
  assert.equal(page.get("search-button").disabled, true);
  for (const expire of [...page.timers]) expire();
  await tick();
  assert.match(page.get("status").textContent, /查询超时/);
  assert.equal(page.get("search-button").disabled, false);
});

test("late responses cannot replace the latest search results", async () => {
  const page = openPage();
  await page.submit("北京市", "咖啡");
  await page.submit("上海市", "公园");
  page.calls[1].callback("complete", { poiList: { pois: [{ ...poi, name: "公园" }], count: 1 } });
  await tick();
  page.calls[0].callback("error", { info: "OLD_ERROR" });
  await tick();
  assert.equal(page.get("results").children[0].children[0].textContent, "公园");
  assert.equal(page.get("status").classList.contains("error"), false);
});

test("pagination stops at the provider's 200-result limit", async () => {
  const page = openPage(callback => callback("complete", { poiList: { pois: [poi], count: 500 } }));
  await page.submit();
  for (let number = 2; number <= 10; number++) {
    page.get("next-page").fire("click");
    await tick();
  }
  assert.equal(page.calls.length, 10);
  assert.equal(page.calls[9].options.pageIndex, 10);
  assert.equal(page.get("next-page").disabled, true);
  assert.match(page.get("status").textContent, /最多可查看前 200 条/);
});

test("entrance POI from city-limited tips appears when ordinary search has no result", async () => {
  const gate = { id: "GATE123", name: "日照职业技术大学西门", district: "山东省日照市东港区", location: "119.5,35.4" };
  const page = openPage(
    callback => callback("no_data", {}), null, null,
    callback => callback("complete", { tips: [gate, { name: "无 ID 建议" }] })
  );
  await page.submit("日照市", "日照职业技术大学西门");
  assert.equal(page.tipCalls[0].options.city, "日照市");
  assert.equal(page.tipCalls[0].options.citylimit, true);
  assert.equal(page.tipCalls[0].options.datatype, "poi");
  assert.equal(page.get("results").children[0].children[0].textContent, gate.name);
  assert.equal(page.get("results-section").hidden, false);
  assert.equal(page.get("pagination").hidden, true);
  assert.deepEqual(page.detailCalls, [gate.id]);
});

test("exact entrance suggestion survives a full page of parent results", async () => {
  const parents = Array.from({ length: 20 }, (_, index) => ({ id: "PARENT" + index, name: "附近地点" + index }));
  const gate = { id: "GATE123", name: "日照职业技术大学(西门)" };
  const page = openPage(
    callback => callback("complete", { poiList: { pois: parents, count: 40 } }),
    null, null,
    callback => callback("complete", { tips: [{ id: "OTHER", name: "其他地点" }, gate] })
  );
  await page.submit("日照市", "日照职业技术大学西门");
  assert.equal(page.get("results").children.length, 22);
  parents.forEach(parent => assert.equal(page.get("results").children.some(card => card.children[0].textContent === parent.name), true));
  assert.equal(page.get("results").children.some(card => card.children[0].textContent === gate.name), true);
});

test("exact nested entrance survives when it follows a full page of parent POIs", async () => {
  const parents = Array.from({ length: 20 }, (_, index) => ({ id: "PARENT" + index, name: "附近地点" + index }));
  const gate = { id: "GATE123", name: "日照职业技术大学西门" };
  parents[19].children = [gate];
  const page = openPage(callback => callback("complete", { poiList: { pois: parents, count: 20 } }));
  await page.submit("日照市", gate.name);
  assert.equal(page.get("results").children.length, 21);
  assert.equal(page.get("results").children.some(card => card.children[0].textContent === gate.name), true);
});

test("ordinary results remain usable while the optional entrance lookup is slow or fails", async () => {
  let respondTip;
  const page = openPage(
    callback => callback("complete", { poiList: { pois: [poi], count: 40 } }),
    null, null,
    callback => { respondTip = callback; }
  );
  await page.submit();
  assert.equal(page.get("results-section").hidden, false);
  assert.equal(page.get("results").children[0].children[0].textContent, poi.name);
  assert.equal(page.get("search-button").disabled, false);
  assert.equal(page.get("next-page").disabled, false);
  respondTip("error", {});
  await tick();
  assert.equal(page.get("results").children.length, 1);
  assert.match(page.get("status").textContent, /相关地点提示暂时无法查询/);
});

test("late entrance suggestions cannot enter the next search results", async () => {
  const callbacks = [];
  const page = openPage(
    (callback, number) => callback("complete", { poiList: { pois: [{ ...poi, id: "POI" + number, name: "地点" + number }], count: 1 } }),
    null, null,
    callback => callbacks.push(callback)
  );
  await page.submit("日照市", "旧地点");
  await page.submit("日照市", "新地点");
  callbacks[0]("complete", { tips: [{ id: "OLD_GATE", name: "旧地点西门" }] });
  callbacks[1]("no_data", {});
  await tick();
  assert.equal(page.get("results").children.length, 1);
  assert.equal(page.get("results").children[0].children[0].textContent, "地点2");
});

test("nested child POI is shown and details enrich the matching ID only", async () => {
  const gate = { id: "GATE123", name: "日照职业技术大学西门", location: "119.5,35.4" };
  const parent = { id: "CAMPUS123", name: "日照职业技术大学", children: [gate] };
  const page = openPage(
    callback => callback("complete", { poiList: { pois: [parent], count: 1 } }),
    null, null,
    callback => callback("complete", { tips: [gate] }),
    (callback, id) => callback("complete", { poiList: { pois: [
      { id: id === gate.id ? gate.id : "UNRELATED", name: "详情数据", typecode: "141201" }
    ] } })
  );
  await page.submit("日照市", "日照职业技术大学西门");
  await tick();
  assert.equal(page.get("results").children.length, 2);
  const gateCard = page.get("results").children[1];
  assert.equal(gateCard.children[0].textContent, "详情数据");
  assert.equal(gateCard.children[1].children.some(field => field.textContent === "类型编码"), true);
  assert.equal(page.get("results").children[0].children[0].textContent, parent.name);
});

test("a new search prevents late detail responses from replacing its cards", async () => {
  const detailCallbacks = [];
  const page = openPage(
    (callback, number) => callback("complete", { poiList: { pois: [{ ...poi, id: number === 1 ? "OLD" : "NEW", name: number === 1 ? "旧地点" : "新地点" }], count: 1 } }),
    null, null, null,
    callback => detailCallbacks.push(callback)
  );
  await page.submit("日照市", "旧地点");
  await page.submit("日照市", "新地点");
  detailCallbacks[0]("complete", { poiList: { pois: [{ id: "OLD", name: "迟到详情" }] } });
  await tick();
  assert.equal(page.get("results").children[0].children[0].textContent, "新地点");
});
