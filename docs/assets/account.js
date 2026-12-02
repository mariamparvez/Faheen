import { firebaseConfig } from "./firebase-config.js";

const status = document.getElementById("account-status");
const signInButton = document.getElementById("google-sign-in");
const signOutButton = document.getElementById("google-sign-out");

if (firebaseConfig?.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId) {
  connect().catch(() => {
    status.textContent = "Google sign-in could not load. Refresh and try again.";
  });
}

async function connect() {
  const [{ initializeApp }, { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut }] =
    await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js"),
    ]);

  const auth = getAuth(initializeApp(firebaseConfig));
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  onAuthStateChanged(auth, user => {
    signInButton.disabled = false;
    signInButton.hidden = Boolean(user);
    signOutButton.hidden = !user;
    status.textContent = user ? `Signed in as ${user.email || "your Google Account"}.` : "Choose the Google Account you want to use.";
  });

  signInButton.addEventListener("click", async () => {
    signInButton.disabled = true;
    try {
      await signInWithPopup(auth, provider);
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
