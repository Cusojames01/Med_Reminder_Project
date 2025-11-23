import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeApp } from "firebase/app";
import { getReactNativePersistence, initializeAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyCGp_IVUVOy-UY_QfxlV6-QboQPoax7xH4",
  authDomain: "medreminder-ea1f0.firebaseapp.com",
  projectId: "medreminder-ea1f0",
  storageBucket: "medreminder-ea1f0.appspot.com",
  messagingSenderId: "671722073126",
  appId: "1:671722073126:web:ef2bdc4e77c53828be8ae7"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Auth with AsyncStorage persistence
export const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage)
});

export const db = getFirestore(app);
export const storage = getStorage(app);

export default app;