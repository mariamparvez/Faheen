import { connectAuth, isGoogle, isOwner } from "./portal-auth.js";

const status = document.getElementById("account-status");
const signInButton = document.getElementById("google-sign-in");
const signOutButton = document.getElementById("google-sign-out");

connect().catch(() => { status.textContent = "Google sign-in could not load. Refresh and try again."; });

async function connect() {
  const { auth, sdk } = await connectAuth();
  const { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } = sdk;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  onAuthStateChanged(auth, user => {
    const signedIn = isGoogle(user);
    signInButton.disabled = false;
    signInButton.hidden = signedIn;
    signOutButton.hidden = !user;
    document.getElementById("open-dashboard").hidden = !isOwner(user);
    document.getElementById("open-interview").hidden = !signedIn;
    status.textContent = signedIn ? `Signed in as ${user.email}.` : "Choose the Google Account you want to use.";
  });

  signInButton.addEventListener("click", async () => {
    signInButton.disabled = true;
    try {
      const result = await signInWithPopup(auth, provider);
      if (isOwner(result.user)) location.assign("dashboard.html");
    } catch (error) {
      status.textContent = error.code === "auth/popup-blocked"
        ? "Allow the Google sign-in popup and try again."
        : "Google sign-in did not complete. Try again.";
    } finally {
      signInButton.disabled = false;
    }
  });

  signOutButton.addEventListener("click", async () => {
    signOutButton.disabled = true;
    try {
      await signOut(auth);
    } catch {
      status.textContent = "Could not sign out. Try again.";
    } finally {
      signOutButton.disabled = false;
    }
  });
}
