/** The rules that the fields of both outputs and sensors follow. */
export const deviceValidation = {
  name: (value: string) =>
    value.length <= 64 ? null : "Name must be 64 characters or fewer",
  model: (value: string) => (value ? null : "Choose a model"),
};

/** Checks the address of a device's hardware. */
export function validateAddress(value: string) {
  return value && value.length <= 64
    ? null
    : "Address must be between 1 and 64 characters";
}
