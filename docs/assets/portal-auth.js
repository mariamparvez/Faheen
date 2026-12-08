import { firebaseConfig } from "./firebase-config.js";

export const ownerEmail = "designwithmariam@gmail.com";
export const isGoogle = user => Boolean(user?.emailVerified && user.providerData?.some(p => p.providerId === "google.com"));
export const isOwner = user => isGoogle(user) && user.email?.toLowerCase() === ownerEmail;

export async function connectAuth() {
  const [app, sdk] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js"),
  ]);
  const instance = app.getApps().find(item => item.name === "[DEFAULT]") || app.initializeApp(firebaseConfig);
  return { auth: sdk.getAuth(instance), sdk };
}
