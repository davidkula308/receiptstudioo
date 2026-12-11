// This device's license registration, kept in the browser. The server decides whether it is still valid.
const DEVICE_KEY = "rs-device-id";
const TOKEN_KEY = "rs-device-token";

export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}
export const getDeviceToken = () => localStorage.getItem(TOKEN_KEY);
export const setDeviceToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearDeviceToken = () => localStorage.removeItem(TOKEN_KEY);
