/** The rules that the fields of both outputs and sensors follow. */
export const deviceValidation = {
  name: (value: string) =>
    value.trim() !== "" && value.length <= 64
      ? null
      : "Name must be between 1 and 64 characters",
  model: (value: string) => (value ? null : "Choose a model"),
};

export function validateAddress(value: string) {
  return value && value.length <= 64
    ? null
    : "Address must be between 1 and 64 characters";
}
