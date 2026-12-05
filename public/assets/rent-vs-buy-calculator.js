(function (root, factory) {
  "use strict";
  const calculator = factory();
  if (typeof module === "object" && module.exports) module.exports = calculator;
  if (root) root.RentBuyCalculator = calculator;
})(typeof window === "undefined" ? null : window, function () {
  "use strict";

  const rules = {
    housePrice: ["房价", 1, 1000000000000],
    monthlyRent: ["目前月租", 0, 1000000000],
    depositRate: ["存款年利率", 0, 100],
    mortgageRate: ["房贷年利率", 0, 100],
    downPaymentRate: ["首付比例", 0, 100],
    loanYears: ["房贷期限", 1, 40, true],
    comparisonYears: ["比较期", 1, 40, true],
    priceGrowthRate: ["房价年变化率", -50, 50],
    rentGrowthRate: ["房租年变化率", -50, 50],
    holdingCostRate: ["每年持有费用", 0, 100],
    purchaseCostRate: ["购入费用", 0, 100],
    saleCostRate: ["卖出费用", 0, 100]
  };

  function validate(input) {
    for (const [key, [label, min, max, integer]] of Object.entries(rules)) {
      const value = input[key];
      if (typeof value !== "number" || !Number.isFinite(value)) throw new RangeError("请填写有效的" + label + "。");
      if (value < min || value > max || integer && !Number.isInteger(value)) {
        throw new RangeError(label + "须在 " + min + " 至 " + max + " 之间" + (integer ? "，且为整数" : "") + "。");
      }
    }
  }

  function calculate(input) {
    validate(input);
    const price = input.housePrice;
    const downPayment = price * input.downPaymentRate / 100;
    const loanPrincipal = price - downPayment;
    const purchaseCost = price * input.purchaseCostRate / 100;
    const loanMonths = input.loanYears * 12;
    const comparisonMonths = input.comparisonYears * 12;
    const loanMonthlyRate = input.mortgageRate / 1200;
    const depositMonthlyRate = Math.pow(1 + input.depositRate / 100, 1 / 12) - 1;
    const monthlyPayment = loanPrincipal === 0 ? 0 : loanMonthlyRate === 0
      ? loanPrincipal / loanMonths
      : loanPrincipal * loanMonthlyRate / (1 - Math.pow(1 + loanMonthlyRate, -loanMonths));
    const monthlyHoldingCost = price * input.holdingCostRate / 1200;

    let remainingLoan = loanPrincipal;
    let rentCost = 0;
    let buyCost = downPayment + purchaseCost;
    let totalRent = 0;
    let totalMortgage = 0;
    let totalInterest = 0;

    // Monthly payments and rent occur at month end. Principal is repaid only during the loan term.
    for (let month = 1; month <= comparisonMonths; month++) {
      const rent = input.monthlyRent * Math.pow(1 + input.rentGrowthRate / 100, Math.floor((month - 1) / 12));
      let installment = 0;
      if (month <= loanMonths && loanPrincipal > 0) {
        const interest = remainingLoan * loanMonthlyRate;
        const principalPaid = month === loanMonths ? remainingLoan : Math.min(remainingLoan, monthlyPayment - interest);
        installment = principalPaid + interest;
        remainingLoan -= principalPaid;
        totalInterest += interest;
      }
      const discountFactor = Math.pow(1 + depositMonthlyRate, month);
      rentCost += rent / discountFactor;
      buyCost += (installment + monthlyHoldingCost) / discountFactor;
      totalRent += rent;
      totalMortgage += installment;
    }

    const finalHouseValue = price * Math.pow(1 + input.priceGrowthRate / 100, input.comparisonYears);
    const saleCost = finalHouseValue * input.saleCostRate / 100;
    const netEquity = finalHouseValue - saleCost - remainingLoan;
    buyCost -= netEquity / Math.pow(1 + depositMonthlyRate, comparisonMonths);

    return {
      rentCost, buyCost, difference: buyCost - rentCost,
      downPayment, loanPrincipal, monthlyPayment, purchaseCost,
      totalRent, totalMortgage, totalInterest,
      totalHoldingCost: monthlyHoldingCost * comparisonMonths,
      finalHouseValue, remainingLoan: Math.max(0, remainingLoan), saleCost, netEquity
    };
  }

  return { calculate };
});
