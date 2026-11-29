export async function getItemAsync(
  key: string
): Promise<string | null> {
  if (typeof window === "undefined") return null;

  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function setItemAsync(
  key: string,
  value: string
): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Browser storage is unavailable.");
  }

  window.localStorage.setItem(key, value);
}
