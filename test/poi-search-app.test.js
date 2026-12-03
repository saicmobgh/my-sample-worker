const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "../public/assets/poi-search-app.js"), "utf8");
const tick = () => new Promise(setImmediate);

function openPage(respond, loadPlugin) {
  const elements = new Map();
  const calls = [];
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
      PlaceSearch: class {
        constructor(options) { this.options = options; }
        search(keyword, callback) {
          calls.push({ keyword, options: this.options, callback });
          if (respond) respond(callback, calls.length);
        }
      }
    }
  };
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
  return { get, calls, submit, timers, pluginLoads: () => pluginLoads };
}

const poi = {
  id: "B123", name: "测试咖啡", pname: "北京市", cityname: "北京市", adname: "海淀区",
  address: "测试路 1 号", type: "餐饮服务;咖啡厅", tel: "010-12345678",
  location: { getLng: () => 116.3, getLat: () => 39.9 }
};

test("requires city and keyword before loading the search service", async () => {
  const page = openPage();
  await page.submit("", "咖啡");
  assert.match(page.get("status").textContent, /请选择或输入城市/);
  assert.equal(page.get("city").focused, true);
  await page.submit("北京市", "   ");
  assert.match(page.get("status").textContent, /请输入地点关键词/);
  assert.equal(page.pluginLoads(), 0);
  assert.equal(page.get("search-button").disabled, false);
});

test("search strictly limits results to the selected city and renders details safely", async () => {
  const page = openPage(callback => callback("complete", { poiList: { pois: [poi], count: 1 } }));
  await page.submit("北京市", "  咖啡店  ");
  assert.equal(page.calls[0].options.city, "北京市");
  assert.equal(page.calls[0].options.citylimit, true);
  assert.equal(page.calls[0].options.pageSize, 20);
  assert.equal(page.calls[0].options.pageIndex, 1);
  assert.equal(page.calls[0].keyword, "咖啡店");
  const card = page.get("results").children[0];
  const fields = card.children[1].children;
  assert.equal(card.children[0].textContent, poi.name);
  assert.equal(fields[3].textContent, "北京市 海淀区 测试路 1 号");
  assert.equal(fields[7].textContent, "116.3,39.9");
  assert.equal(fields[9].textContent, poi.tel);
  assert.equal(card.children[2].href, "/poi.html?id=B123");
  assert.equal(page.get("results-section").hidden, false);
  assert.equal(page.get("pagination").hidden, true);
  assert.equal(page.timers.size, 0);
});

test("custom cities and provider text are rendered as text with encoded detail URLs", async () => {
  const unsafe = { id: "B&x=1", name: "<img src=x onerror=alert(1)>", location: ",", address: [] };
  const page = openPage(callback => callback("complete", { poiList: { pois: [unsafe], count: 1 } }));
  page.get("city").value = "other";
  page.get("city").fire("change");
  assert.equal(page.get("custom-city-field").hidden, false);
  page.get("custom-city").value = " 珠海市 ";
  await page.submit("other");
  assert.equal(page.calls[0].options.city, "珠海市");
  const card = page.get("results").children[0];
  assert.equal(card.children[0].textContent, unsafe.name);
  assert.equal(card.children[2].href, "/poi.html?id=B%26x%3D1");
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
