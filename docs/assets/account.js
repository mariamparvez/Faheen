// Sign up / sign in with Google. One account (the owner's) opens the workspace for now.
import { connectAuth, isGoogle, isOwner } from "./portal-auth.js";

const $ = id => document.getElementById(id);
const google = $("google"), status = $("status");
let mode = new URLSearchParams(location.search).get("mode") === "signin" ? "signin" : "signup";
const label = () => {
  $("googleLabel").textContent = mode === "signin" ? "Sign in with Google" : "Sign up with Google";
  $("switchWrap").firstChild.textContent = mode === "signin" ? "New to Faheen? " : "Already have an account? ";
  $("switch").textContent = mode === "signin" ? "Create an account" : "Sign in";
  document.title = (mode === "signin" ? "Sign in" : "Sign up") + " · Faheen";
};
$("switch").onclick = () => { mode = mode === "signin" ? "signup" : "signin"; label(); };
label();

const say = (text, err) => { status.textContent = text; status.classList.toggle("err", !!err); };
const remember = user => { try { localStorage.setItem("faheen:profile", JSON.stringify({ name: user.displayName || "", email: user.email })); } catch {} };

connectAuth().then(({ auth, sdk }) => {
  const provider = new sdk.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  sdk.onAuthStateChanged(auth, user => {
    google.disabled = false;
    const owner = isOwner(user);
    $("continue").hidden = !owner;
    if (owner) { remember(user); $("continue").textContent = `Continue as ${(user.displayName || user.email).split(" ")[0]}`; say(`Signed in as ${user.email}.`); }
    else if (isGoogle(user)) say(`Signed in as ${user.email}. Faheen is invite-only for now — ask Mariam to add this account.`, true);
  });
  google.onclick = async () => {
    google.disabled = true; say("Opening Google…");
    try {
      const { user } = await sdk.signInWithPopup(auth, provider);
      if (isOwner(user)) { remember(user); location.assign(localStorage.getItem("faheen:workspace") ? "dashboard.html" : "onboarding.html"); }
    } catch (error) {
      say(error.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow pop-ups for this site and try again."
        : error.code === "auth/popup-closed-by-user" ? "The Google window was closed before signing in." : "Google sign-in didn't finish. Try again.", true);
    } finally { google.disabled = false; }
  };
}).catch(() => say("Google sign-in couldn't load. Check your connection and refresh.", true));
