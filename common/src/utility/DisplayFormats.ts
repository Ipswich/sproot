function formatDecimalReadingForDisplay(data: string): string {
  return parseFloat(data).toFixed(3);
}

function formatNumberForDisplay(value: number | string): string {
  const num = Number(value);
  if (!isFinite(num)) return String(value);
  return num.toFixed(3).replace(/\.?0+$/, "") || "0";
}

function convertCelsiusToFahrenheit(value: number | string | undefined | null): number | undefined {
  if (value == undefined || value == null) {
    return undefined;
  }
  const fahrenheitValue = (parseFloat(value.toString()) * 9) / 5 + 32;
  return Number(formatDecimalReadingForDisplay(fahrenheitValue.toString()));
}

export { formatDecimalReadingForDisplay, formatNumberForDisplay, convertCelsiusToFahrenheit };
