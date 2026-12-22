import { useState } from "react";

/** State that is kept in local storage, and read again when the key changes. */
export function useStoredValue<T>(
  key: string,
  parse: (stored: string | null) => T,
  serialize: (value: T) => string = String,
): [T, (value: T) => void] {
  const read = () => ({ key, value: parse(localStorage.getItem(key)) });
  const [state, setState] = useState(read);
  let current = state;
  if (state.key !== key) {
    current = read();
    setState(current);
  }

  return [
    current.value,
    (value) => {
      localStorage.setItem(key, serialize(value));
      setState({ key, value });
    },
  ];
}

/** Reads a stored JSON array, or an empty one when it is missing or damaged. */
export function parseStoredArray(stored: string | null): unknown[] {
  try {
    const value: unknown = JSON.parse(stored ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

export function useStoredNames(key: string) {
  return useStoredValue(
    key,
    (stored) => parseStoredArray(stored).map(String),
    JSON.stringify,
  );
}
