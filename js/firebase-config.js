/* Cogno AI-Vision Mission · Google sign-in + database settings
   =====================================================================
   A. GOOGLE SIGN-IN (Google Cloud console → Google Auth Platform)
      1. Clients → Create client → Application type "Web application".
         Authorised JavaScript origins: https://<your-site>.netlify.app  and  http://localhost:8765 (for testing).
      2. Copy its Client ID (ends in .apps.googleusercontent.com) into CQ_GOOGLE_CLIENT_ID below.
      3. Audience → "Publish app" (only email + profile are asked, so Google does not need to review it),
         or keep it in Testing and add every team Gmail under Test users.
      4. Branding → app name "CognoSpace" + logo: that is what teams see in the Google popup.
   B. DATABASE (Firebase Firestore only, no Firebase sign-in), so every laptop shares the same data
      1. console.firebase.google.com → Add project → "Add Firebase to Google Cloud project" → cognoquest.
      2. Build → Firestore Database → Create database → asia-south1 (Mumbai) → production mode.
      3. Rules tab → paste firestore.rules (project root) → Publish.
      4. Project settings → Your apps → </> Web app → copy the config into CQ_FIREBASE below.
   Left empty / null: Google sign-in still works with A, but data stays in this browser only (demo mode). */
window.CQ_GOOGLE_CLIENT_ID = '473595039000-ps081t8icugi6gkkdgmvr0fbbo1crg08.apps.googleusercontent.com';   // Client ID only: never put the client secret here

/* ADMINS: these Gmails open the Admin pages with "Sign in with Google" (lower case).
   */
/* true: "Launch app" asks for Google sign-in first. false: teams sign in only on the Mission page. */
window.CQ_LOGIN_REQUIRED = true;
/* WHO CAN SIGN IN
   true : everyone with a company mail (@cognospace.in) can sign in. Any other mail must be written in CQ_TEAMS or CQ_ADMINS.
   false: ONLY the mails written in CQ_TEAMS and CQ_ADMINS can sign in, also for @cognospace.in. */
window.CQ_DOMAIN_ACCESS = true;
window.CQ_DOMAIN = 'cognospace.in';      // the company mail domain, without the @

/* keep this true. false = any Google account in the world can sign in (the setting above is then ignored). */
window.CQ_ONLY_LISTED = true;

window.CQ_ADMINS = [
  'shreyas.proddutoori@cognospace.in',
  'bharathkumar.siripireddy@cognospace.in',
];

/* TEAMS: tteam name + the Gmail the team signs in with. They show in Admin → Teams / Live
   and the team sees its name after signing in. Mails written here can always sign in. */
window.CQ_TEAMS = [
  // { name: 'Robo Rangers', email: 'roborangers@gmail.com' },
  // { name: 'Tech Titans',  email: 'techtitans@gmail.com' },
  'rnd@cognospace.in',          // no name yet: just the Gmail (the team sets its name itself)
  'obaid.md@cognospace.in',
  'kiran.kesavarapu@cognospace.in',
  'syed.shajiuddin@cognospace.in',
  'uday.kiran@cognospace.in',
  'deepthi.siripuram@cognospace.in',
  'chandana.battula@cognospace.in',
  'pradeep.chinthakuntla@cognospace.in',
  'pallavi.anumolu@cognospace.in',
  'sanjaybatthula24@gmail.com',
  'adithyaglobalschool@gmail.com',
  'avvhssh@gmail.com',
  'exp.learning.fly@gmail.com',
  'anaswarakpillai@globalpublicschool.org',
  'horizonvalleyatp@gmail.com',
  'horizonvalleykadapa@gmail.com',
  'kiran.chiru143@gmail.com',
  'vikasbhabat.ppls@gmail.com',
  'rajapreetham@prathamschool.edu.in',
  'sudhinni@gmail.com',
  'cognospace@km.silveroaks.co.in',
  'skanda.prasannakoppulla@gmail.com',
  'skandaschool2025@gmail.com',
  'harshalnarode06@gmail.com',
  'learning.initiatives@vignan.edu.in',
  'kalpananaga28@gmail.com',
  'arshathajayeags@gmail.com',
  'k.sreedhayan@gmail.com',
  'vithun8912@gmail.com',
  'jaianto08@gmail.com',
  'parveenags2020@gmail.com',
  'cslabhorizonkadapa@gmail.com',
  'priyadarshinee.pattnaik@gmail.com',
  'kirti.upadhyay@adityabirla.com',
  'chakradharareddy@gmail.com',
  'principal@apms.edu.in',
  '2022ghoshmithu@gmail.com',
  'baibhavbehera31@gmail.com',
  'dkmohapatra.ind@gmail.com',
  'sahoomanish975@gmail.com',
  'swainindramani@gmail.com',
  'mailtomaheshwara2014@gmail.com',
  'rohithry2013@gmail.com',
  'bhaargavtej2015@gmail.com',
  'chichilireddyrohithreddy@gmail.com',
  'mrrolexreddy17@gmail.com',
  'kalavathammapalagiri3@gmail.com',
  'vijjigajula143@gmail.com',
  '20sh0274@hyd.silveroaks.co.in',
  'suryaannualday@gmail.com',
  'slokashilpa@gmail.com',
  'cognospaceskanda@gmail.com',
  'rajapreetham18@gmail.com',
  'vandana.som@goldenbeeschool.com',
  'sfscognospace@gmail.com',
  'rian.cognos1@gmail.com',
  'cognoskanda2026@gmail.com',
];
window.CQ_FIREBASE = {
  apiKey: "AIzaSyCVf_kvPjRrATqLxSbDhWUZN1-w9pJZNK4",
  authDomain: "cognoquest-e4479.firebaseapp.com",
  databaseURL: "https://cognoquest-e4479-default-rtdb.asia-southeast1.firebasedatabase.app",   // Realtime Database (remove this line to use Firestore instead)
  projectId: "cognoquest-e4479",
  storageBucket: "cognoquest-e4479.firebasestorage.app",
  messagingSenderId: "958557024860",
  appId: "1:958557024860:web:e3531027ff88f00a7a6c99"
};
/* VIDEO RELAY (TURN), used when the phone and laptop are on different networks and a direct link is blocked
   (common on mobile data and school / office Wi-Fi).
   null = the free shared PeerJS relay: fine for testing, no guarantee on the event day.
   For a reliable event, get a TURN server (for example metered.ca) and write its details here.
   These details are visible to anyone who opens the site, so set a usage limit with the provider. */
window.CQ_TURN = null;
/* example:
window.CQ_TURN = { urls: ['turn:your-server:80', 'turns:your-server:443?transport=tcp'], username: '…', credential: '…' };
*/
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
