/**
 * CAPRIMAX - Monitoreo Caprino de Precisión
 * Firebase Architecture & Initialization (Auth, Firestore & Realtime Database)
 *
 * The real project values live in js/firebase-config.local.js, which is ignored by Git.
 * Copy js/firebase-config.example.js to js/firebase-config.local.js and fill it locally.
 */

// Safe defaults committed to the repository. Do not put real credentials here.
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "TU_API_KEY",
  authDomain: "TU_PROYECTO.firebaseapp.com",
  databaseURL: "https://TU_PROYECTO-default-rtdb.firebaseio.com/",
  projectId: "TU_PROYECTO",
  storageBucket: "TU_PROYECTO.firebasestorage.app",
  messagingSenderId: "TU_MESSAGING_SENDER_ID",
  appId: "TU_APP_ID",
  measurementId: "TU_MEASUREMENT_ID"
};

// Optional local override loaded before this file in the HTML pages.
const firebaseConfig = Object.assign(
  {},
  DEFAULT_FIREBASE_CONFIG,
  window.CaprimaxFirebaseLocalConfig || {}
);

// True only when a real local override was loaded. Placeholder values keep
// fresh clones in the offline engine instead of failing against Firebase.
function hasLocalFirebaseConfig() {
  return !!firebaseConfig.apiKey && firebaseConfig.apiKey.indexOf('TU_') !== 0;
}

// Application State & Helper Service
const CaprimaxFirebase = {
  config: firebaseConfig,
  isLiveFirebaseAvailable: false,
  currentUser: null,

  /**
   * Initialize Firebase services or local persistent mock engine
   */
  init: function () {
    console.log("⚡ [CAPRIMAX Cloud] Initializing Firebase Gateway...");

    // Retrieve stored user session if available
    const sessionUser = localStorage.getItem('caprimax_active_user');
    if (sessionUser) {
      try {
        this.currentUser = JSON.parse(sessionUser);
        console.log("✅ [CAPRIMAX Auth] Active user session restored:", this.currentUser.email);
      } catch (e) {
        console.warn("Could not parse active user session");
      }
    }

    // Check that a real local config was loaded and the Firebase SDK is present.
    if (hasLocalFirebaseConfig() && window.firebase && window.firebase.initializeApp) {
      try {
        if (!window.firebase.apps.length) {
          window.firebase.initializeApp(firebaseConfig);
        }
        this.auth = window.firebase.auth();
        this.firestore = window.firebase.firestore();
        this.rtdb = window.firebase.database();
        this.isLiveFirebaseAvailable = true;
        console.log("🔥 [Firebase Native] Connected to Auth, Firestore & Realtime Database (Project: " + firebaseConfig.projectId + ").");
      } catch (err) {
        console.warn("⚠️ Firebase Initialization Error:", err);
        this.isLiveFirebaseAvailable = false;
      }
    } else {
      console.info("ℹ️ Running in resilient CAPRIMAX AIoT Local Engine (no local Firebase config or SDK scripts available).");
    }
  },

  /**
   * Authenticate user with Email & Password
   */
  login: async function (email, password) {
    if (!this.auth && window.firebase && window.firebase.auth) {
      this.init();
    }

    if (this.isLiveFirebaseAvailable && this.auth) {
      try {
        const userCred = await this.auth.signInWithEmailAndPassword(email, password);
        const uid = userCred.user.uid;

        // Fetch User profile from Firestore
        let profile = {};
        try {
          const doc = await this.firestore.collection('users').doc(uid).get();
          if (doc.exists) {
            profile = doc.data();
          }
        } catch (e) {
          console.warn("Firestore profile fetch warning:", e);
        }

        const userData = {
          uid: uid,
          email: userCred.user.email,
          name: profile.name || email.split('@')[0],
          company: profile.company || 'Explotación Caprina',
          role: profile.role || 'Administrador de Hato',
          token: await userCred.user.getIdToken()
        };

        this.setCurrentUser(userData);
        console.log("🔥 [Firebase Auth] Login successful for UID:", uid);
        return { success: true, user: userData };
      } catch (error) {
        console.error("❌ [Firebase Auth Login Error]", error);
        let errorMsg = error.message;
        if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
          errorMsg = 'Correo electrónico o contraseña incorrectos en Firebase.';
        }
        return { success: false, message: errorMsg };
      }
    }

    // Local / Offline fallback auth logic (only used if Firebase SDK is disabled)
    const registeredUsers = JSON.parse(localStorage.getItem('caprimax_users_db') || '[]');
    const found = registeredUsers.find(u => u.email.toLowerCase() === email.toLowerCase());

    if (found && found.password === password) {
      const userData = {
        uid: found.uid,
        email: found.email,
        name: `${found.firstName} ${found.lastName}`,
        company: found.company,
        phone: found.phone,
        role: 'Administrador de Hato'
      };
      this.setCurrentUser(userData);
      return { success: true, user: userData };
    }

    return { success: false, message: 'Credenciales inválidas en el motor local.' };
  },

  /**
   * Send a real Firebase password-reset email.
   */
  resetPassword: async function (email) {
    if (!this.auth && window.firebase && window.firebase.auth) {
      this.init();
    }

    if (!this.isLiveFirebaseAvailable || !this.auth) {
      throw new Error('El servicio de autenticación no está disponible.');
    }

    await this.auth.sendPasswordResetEmail(email);
    return { success: true };
  },

  /**
   * Register new user in Auth & Firestore
   */
  register: async function (userData) {
    if (!this.auth && window.firebase && window.firebase.auth) {
      this.init();
    }

    // Direct Live Firebase Auth & Firestore Registration
    if (this.isLiveFirebaseAvailable && this.auth) {
      try {
        console.log("🔥 [Firebase Auth] Attempting user registration for:", userData.email);
        const userCred = await this.auth.createUserWithEmailAndPassword(userData.email, userData.password);
        const liveUid = userCred.user.uid;
        console.log("✅ [Firebase Auth] User created with UID:", liveUid);

        // Save Profile to Firestore (users/{uid})
        try {
          await this.firestore.collection('users').doc(liveUid).set({
            name: `${userData.firstName} ${userData.lastName}`,
            firstName: userData.firstName,
            lastName: userData.lastName,
            email: userData.email,
            company: userData.company,
            phone: userData.phone,
            role: 'Administrador de Hato',
            createdAt: window.firebase.firestore.FieldValue.serverTimestamp()
          });
          console.log("✅ [Firestore] User document created at users/" + liveUid);
        } catch (fsErr) {
          console.error("❌ [Firestore Document Write Error]", fsErr);
        }

        // Initialize Realtime Database Monitoring Node (monitoring/{uid})
        try {
          this.initMonitoringNodeForUser(liveUid, userData.company);
          console.log("✅ [Realtime DB] Node initialized at monitoring/" + liveUid);
        } catch (rtdbErr) {
          console.error("❌ [Realtime DB Write Error]", rtdbErr);
        }

        const newUser = {
          uid: liveUid,
          email: userData.email,
          name: `${userData.firstName} ${userData.lastName}`,
          company: userData.company,
          phone: userData.phone,
          role: 'Administrador de Hato'
        };

        this.setCurrentUser(newUser);

        return { success: true, user: newUser };
      } catch (authErr) {
        console.error("❌ [Firebase Auth Error]", authErr);
        let errorMsg = authErr.message;
        if (authErr.code === 'auth/email-already-in-use') {
          errorMsg = 'El correo electrónico ya se encuentra registrado en Firebase Auth.';
        } else if (authErr.code === 'auth/weak-password') {
          errorMsg = 'La contraseña es demasiado débil (mínimo 6 caracteres).';
        } else if (authErr.code === 'auth/invalid-email') {
          errorMsg = 'El formato del correo electrónico es inválido.';
        }
        return { success: false, message: errorMsg };
      }
    }

    // Local / Offline fallback (only used if Firebase SDK is disabled)
    const uid = 'UID-CAPRI-' + Date.now();
    const newUser = {
      uid: uid,
      email: userData.email,
      firstName: userData.firstName,
      lastName: userData.lastName,
      company: userData.company,
      phone: userData.phone,
      password: userData.password,
      createdAt: new Date().toISOString()
    };

    const registeredUsers = JSON.parse(localStorage.getItem('caprimax_users_db') || '[]');
    registeredUsers.push(newUser);
    localStorage.setItem('caprimax_users_db', JSON.stringify(registeredUsers));

    this.initMonitoringNodeForUser(newUser.uid, newUser.company);
    return { success: true, user: newUser };
  },

  /**
   * Save user session locally
   */
  setCurrentUser: function (userData) {
    this.currentUser = userData;
    localStorage.setItem('caprimax_active_user', JSON.stringify(userData));
  },

  /**
   * Logout user
   */
  logout: function () {
    if (this.isLiveFirebaseAvailable && this.auth) {
      this.auth.signOut();
    }
    this.currentUser = null;
    localStorage.removeItem('caprimax_active_user');
    window.location.href = 'login.html';
  },

  /**
   * Initialize clean monitoring dataset in Realtime Database (monitoring/{uid}) for new users
   */
  initMonitoringNodeForUser: function (uid, companyName) {
    const rtdbPath = `monitoring/${uid}`;
    const initialMonitoringData = {
      meta: {
        company: companyName || 'Explotación Caprina',
        lastSync: new Date().toISOString(),
        totalGoats: 0,
        lactatingGoats: 0,
        gestatingGoats: 0
      },
      telemetry: {
        avgBodyTemp: 0,
        avgActivityLevel: "Sin sensores vinculados",
        waterConsumptionLitersDay: 0,
        activeSensorsCount: 0
      }
    };

    // Realtime Database is no longer used: the platform stores every dataset in
    // Firestore. This keeps a local snapshot only, so registering never fires a
    // permission_denied warning against an unused node.
    localStorage.setItem(`caprimax_rtdb_${uid}`, JSON.stringify(initialMonitoringData));
  },

  /**
   * Sync Realtime Data for currently logged in UID
   */
  syncRealtimeData: function (uid, callback) {
    if (!uid) return;

    if (this.isLiveFirebaseAvailable && this.rtdb) {
      this.rtdb.ref(`monitoring/${uid}`).on('value', snapshot => {
        const data = snapshot.val();
        if (callback) callback(data);
      });
    } else {
      // Local sync simulation
      const data = JSON.parse(localStorage.getItem(`caprimax_rtdb_${uid}`)) || {
        meta: { company: 'Explotación Caprina', lastSync: new Date().toISOString() },
        telemetry: { avgBodyTemp: 38.6, avgActivityLevel: 'Normal', waterConsumptionLitersDay: 240, activeSensorsCount: 12 }
      };
      if (callback) callback(data);
    }
  }
};

// Initialize on script load
document.addEventListener('DOMContentLoaded', () => {
  CaprimaxFirebase.init();
});

// Export globally
window.CaprimaxFirebase = CaprimaxFirebase;
