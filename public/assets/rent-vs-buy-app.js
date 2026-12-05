(function () {
  "use strict";

  const form = document.getElementById("comparison-form");
  const status = document.getElementById("calculator-status");
  const result = document.getElementById("comparison-result");
  const fields = {
    housePrice: "house-price",
    monthlyRent: "monthly-rent",
    depositRate: "deposit-rate",
    mortgageRate: "mortgage-rate",
    downPaymentRate: "down-payment-rate",
    loanYears: "loan-years",
    comparisonYears: "comparison-years",
    priceGrowthRate: "price-growth-rate",
    rentGrowthRate: "rent-growth-rate",
    holdingCostRate: "holding-cost-rate",
    purchaseCostRate: "purchase-cost-rate",
    saleCostRate: "sale-cost-rate"
  };
  const labels = {
    housePrice: "房价", monthlyRent: "目前月租", depositRate: "存款年利率", mortgageRate: "房贷年利率",
    downPaymentRate: "首付比例", loanYears: "房贷期限", comparisonYears: "比较期",
    priceGrowthRate: "房价年变化率", rentGrowthRate: "房租年变化率", holdingCostRate: "每年持有费用",
    purchaseCostRate: "购入费用", saleCostRate: "卖出费用"
  };
  const outputs = {
    rentCost: "rent-cost", buyCost: "buy-cost", downPayment: "down-payment",
    loanPrincipal: "loan-principal", monthlyPayment: "monthly-payment",
    totalRent: "total-rent", totalMortgage: "total-mortgage", totalInterest: "total-interest",
    purchaseCost: "purchase-cost", totalHoldingCost: "total-holding-cost",
    finalHouseValue: "final-house-value", remainingLoan: "remaining-loan",
    saleCost: "sale-cost", netEquity: "net-equity"
  };
  const formatter = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 0 });

  function readInput() {
    const input = {};
    for (const [key, id] of Object.entries(fields)) {
      const raw = document.getElementById(id).value.trim();
      if (!raw) throw new Error("请填写" + labels[key] + "。");
      input[key] = Number(raw);
    }
    return input;
  }

  function update() {
    try {
      const input = readInput();
      const data = window.RentBuyCalculator.calculate(input);
      for (const [key, id] of Object.entries(outputs)) {
        document.getElementById(id).textContent = formatter.format(data[key]);
      }
      const difference = data.difference;
      const nearEqual = Math.abs(difference) < 0.5;
      document.getElementById("outcome-label").textContent = nearEqual ? "两者成本基本相同" : difference > 0 ? "租房成本更低" : "买房成本更低";
      document.getElementById("difference-amount").textContent = formatter.format(Math.abs(difference));
      document.getElementById("outcome-explanation").textContent = "比较期 " + input.comparisonYears + " 年；金额已按存款利率折现至今天，买房成本已扣除期末房屋净回收。";
      status.textContent = "已按当前输入重新计算。";
      status.classList.remove("error");
      result.hidden = false;
    } catch (error) {
      result.hidden = true;
      status.textContent = error.message;
      status.classList.toggle("error", !error.message.startsWith("请填写"));
    }
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    update();
    if (result.hidden) {
      const invalid = Object.values(fields).map(function (id) { return document.getElementById(id); })
        .find(function (input) { return !input.value.trim() || !input.checkValidity(); });
      if (invalid) {
        const details = invalid.closest("details");
        if (details) details.open = true;
        invalid.focus();
      }
    }
  });
  form.addEventListener("input", update);
})();
