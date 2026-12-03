/* Réglages de la version en ligne.
   firebase : le bloc firebaseConfig donné par la console Firebase (laisser null = appli locale sans comptes).
   admins   : e-mails des comptes de la direction (accès complet). */
window.APP_CONFIG = {
  firebase: {
    apiKey: "AIzaSyCsRb3yHLfSf801XsKI_PZ7PBqy39T8nG8",
    authDomain: "flamboyant-notes.firebaseapp.com",
    projectId: "flamboyant-notes",
    storageBucket: "flamboyant-notes.firebasestorage.app",
    messagingSenderId: "346009970437",
    appId: "1:346009970437:web:2226c44112630ddb06b96c"
  },
  admins: ['davidsonlegrand13@gmail.com'],
  loginDomain: 'profs.flamboyant.app'
};
if (window.APP_CONFIG.firebase || window.FakeCloud) window.STORE_KEY = 'releve_flamboyant_online_v1';
