/** How head office shows a measure. A missing value is a dash, never a zero. */
export const STATUS_LABEL = {
  live: "Live",
  launching: "Launching",
  paused: "Paused",
};

const fixed = (places) => ({
  format: (value) => Number(value).toLocaleString("en-US", { maximumFractionDigits: places }),
});
const whole = fixed(0);
const oneDecimal = fixed(1);
const twoDecimals = fixed(2);

/** @param {{ value: number|null, unit: string, currency: string|null }} metric */
export function formatMetric(metric) {
  if (!metric || metric.value == null) return "–";
  const { value, unit, currency } = metric;
  if (unit === "money") return `${currency || ""} ${whole.format(value)}`.trim();
  if (unit === "percent") return `${oneDecimal.format(value)}%`;
  if (unit === "minutes") return `${oneDecimal.format(value)} min`;
  if (unit === "ratio") return twoDecimals.format(value);
  return whole.format(value);
}

/** "$1,234" for the dollars beside a country's own money; "" when there is no rate. */
export function formatUsd(metric) {
  if (!metric || metric.usd == null) return "";
  return `$${whole.format(metric.usd)}`;
}

/**
 * Money may only be added when every amount is in the same currency. Head
 * office never does it across countries; this is here so a mistake shows up
 * as a refusal instead of a wrong number.
 */
export function sumMetrics(metrics) {
  const present = (metrics || []).filter((m) => m && m.value != null);
  const currencies = new Set(present.map((m) => m.currency || null));
  if (currencies.size > 1) {
    throw new Error("Amounts in different currencies cannot be added");
  }
  return present.reduce((sum, m) => sum + m.value, 0);
}
