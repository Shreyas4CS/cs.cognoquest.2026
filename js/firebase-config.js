/* Cogno AI-Vision Mission · Google sign-in + database settings
   =====================================================================
   A. GOOGLE SIGN-IN (Google Cloud console → Google Auth Platform)
      1. Clients → Create client → Application type "Web application".
         Authorised JavaScript origins: https://<your-site>.netlify.app  and  http://localhost:8765 (for testing).
      2. Copy its Client ID (ends in .apps.googleusercontent.com) into CQ_GOOGLE_CLIENT_ID below.
      3. Audience → "Publish app" (only email + profile are asked, so Google does not need to review it),
         or keep it in Testing and add every team Gmail under Test users.
      4. Branding → app name "CognoSpace" + logo: that is what teams see in the Google popup.
   B. DATABASE (Firebase Firestore), so every laptop shares the same data
      1. console.firebase.google.com → Add project → choose your EXISTING Google Cloud project (the same one as A).
      2. Project settings → Your apps → Web app → copy the config into CQ_FIREBASE below.
      3. Authentication → Sign-in method → Google → Enable. (Teams still sign in with the client from A:
         the app hands that Google sign-in to Firebase so the database rules know who is who.)
         If Firebase is in a DIFFERENT Google Cloud project, add the Client ID from A under
         Google → "Allowlist client IDs from external projects".
      4. Firestore Database → create it, then paste firestore.rules (project root) into the Rules tab with your admin Gmail(s).
   Left empty / null: Google sign-in still works with A, but data stays in this browser only (demo mode). */
window.CQ_GOOGLE_CLIENT_ID = '473595039000-ps081t8icugi6gkkdgmvr0fbbo1crg08.apps.googleusercontent.com';   // Client ID only: never put the client secret here

/* ADMINS: these Gmails open the Admin pages with "Sign in with Google" (lower case).
   With Firebase, put the same Gmails in firestore.rules → isAdmin() too. */
window.CQ_ADMINS = [
  // 'organiser@gmail.com',
];

/* TEAMS: team name + the Gmail the team signs in with. They show in Admin → Teams / Live
   and the team sees its name after signing in. (Teams can also be added in Admin → Teams.) */
window.CQ_TEAMS = [
  // { name: 'Robo Rangers', email: 'roborangers@gmail.com' },
  // { name: 'Tech Titans',  email: 'techtitans@gmail.com' },
];
window.CQ_FIREBASE = null;
/* example:
window.CQ_FIREBASE = {
  apiKey: "AIza…",
  authDomain: "your-project.firebaseapp.com",
  projectId: "your-project",
  storageBucket: "your-project.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abc123"
};
*/
