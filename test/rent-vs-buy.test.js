const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const { calculate } = require("../public/assets/rent-vs-buy-calculator.js");

function inputs(overrides = {}) {
  return {
    housePrice: 120000, monthlyRent: 1000, depositRate: 0, mortgageRate: 0,
    downPaymentRate: 30, loanYears: 10, comparisonYears: 1,
    priceGrowthRate: 0, rentGrowthRate: 0, holdingCostRate: 0,
    purchaseCostRate: 0, saleCostRate: 0, ...overrides
  };
}

function close(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) < tolerance, "expected " + actual + " ≈ " + expected);
}

test("zero-rate amortization and sale net out repaid principal", () => {
  const result = calculate(inputs({ downPaymentRate: 0 }));
  close(result.monthlyPayment, 1000);
  close(result.totalMortgage, 12000);
  close(result.remainingLoan, 108000);
  close(result.netEquity, 12000);
  close(result.buyCost, 0);
  close(result.rentCost, 12000);
  close(result.difference, -12000);
});

test("mortgage stops after maturity even when the comparison lasts longer", () => {
  const result = calculate(inputs({ downPaymentRate: 0, loanYears: 1, comparisonYears: 2 }));
  close(result.totalMortgage, 120000);
  close(result.remainingLoan, 0);
  close(result.totalRent, 24000);
  close(result.buyCost, 0);
});

test("positive-rate mortgage uses equal installments and tracks remaining balance", () => {
  const principal = 120000;
  const monthlyRate = 0.12 / 12;
  const months = 24;
  const payment = principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
  const result = calculate(inputs({ downPaymentRate: 0, mortgageRate: 12, loanYears: 2 }));
  const expectedBalance = principal * Math.pow(1 + monthlyRate, 12)
    - payment * (Math.pow(1 + monthlyRate, 12) - 1) / monthlyRate;
  close(result.monthlyPayment, payment);
  close(result.remainingLoan, expectedBalance);
  close(result.totalInterest, result.totalMortgage - (principal - expectedBalance));
  close(result.buyCost, result.totalInterest);
});

test("standard 100,000 at 4% for 30 years yields about 477.42 monthly", () => {
  const result = calculate(inputs({ housePrice: 100000, downPaymentRate: 0, mortgageRate: 4, loanYears: 30 }));
  close(result.monthlyPayment, 477.42, 0.01);
});

test("annual deposit yield discounts monthly rent and terminal home proceeds", () => {
  const depositRate = (Math.pow(1.01, 12) - 1) * 100;
  const result = calculate(inputs({ downPaymentRate: 100, depositRate }));
  const expectedRent = 1000 * (1 - Math.pow(1.01, -12)) / 0.01;
  close(result.rentCost, expectedRent);
  close(result.buyCost, 120000 - 120000 / Math.pow(1.01, 12));
  close(result.difference, result.buyCost - result.rentCost);
  assert.ok(result.difference > 0);
});

test("full-cash purchase, rent growth and transaction costs reconcile", () => {
  const result = calculate(inputs({
    housePrice: 100000, downPaymentRate: 100, comparisonYears: 2,
    priceGrowthRate: 10, rentGrowthRate: 10, holdingCostRate: 1,
    purchaseCostRate: 2, saleCostRate: 3
  }));
  close(result.monthlyPayment, 0);
  close(result.totalRent, 25200);
  close(result.rentCost, 25200);
  close(result.finalHouseValue, 121000);
  close(result.purchaseCost, 2000);
  close(result.saleCost, 3630);
  close(result.totalHoldingCost, 2000);
  close(result.netEquity, 117370);
  close(result.buyCost, 100000 + 2000 + 2000 - 117370);
});

test("invalid or incomplete financial inputs cannot produce misleading results", () => {
  for (const override of [
    { housePrice: undefined }, { housePrice: 0 }, { depositRate: -1 },
    { downPaymentRate: 101 }, { loanYears: 2.5 }, { comparisonYears: 0 },
    { priceGrowthRate: -51 }, { monthlyRent: Number.POSITIVE_INFINITY }
  ]) {
    assert.throws(() => calculate(inputs(override)), RangeError);
  }
});

test("page is linked and recalculates from its input fields", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/rent-vs-buy.html"), "utf8");
  const home = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
  assert.match(home, /href="\/rent-vs-buy.html"/);
  assert.match(html, /src="\/assets\/rent-vs-buy-calculator.js"/);
  const elements = new Map();
  function element() {
    const listeners = {};
    const classes = new Set();
    return {
      value: "", hidden: true, textContent: "", focused: false,
      classList: { add: name => classes.add(name), remove: name => classes.delete(name), toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name) },
      addEventListener(name, listener) { listeners[name] = listener; },
      fire(name) { listeners[name]({ preventDefault() {} }); },
      checkValidity() { return this.value !== ""; },
      focus() { this.focused = true; },
      closest() { return null; }
    };
  }
  const document = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/assets/rent-vs-buy-app.js"), "utf8"), {
    document, window: { RentBuyCalculator: { calculate } }, Intl
  });
  const ids = {
    "house-price": 120000, "monthly-rent": 1000, "deposit-rate": 0, "mortgage-rate": 0,
    "down-payment-rate": 0, "loan-years": 10, "comparison-years": 1,
    "price-growth-rate": 0, "rent-growth-rate": 0, "holding-cost-rate": 0,
    "purchase-cost-rate": 0, "sale-cost-rate": 0
  };
  for (const [id, value] of Object.entries(ids)) {
    assert.match(html, new RegExp('id="' + id + '"'));
    document.getElementById(id).value = String(value);
  }
  document.getElementById("comparison-form").fire("input");
  assert.equal(document.getElementById("comparison-result").hidden, false);
  assert.equal(document.getElementById("outcome-label").textContent, "买房成本更低");
  assert.match(document.getElementById("difference-amount").textContent, /12,000/);
  document.getElementById("monthly-rent").value = "";
  document.getElementById("comparison-form").fire("input");
  assert.equal(document.getElementById("comparison-result").hidden, true);
  document.getElementById("comparison-form").fire("submit");
  assert.equal(document.getElementById("monthly-rent").focused, true);
});
