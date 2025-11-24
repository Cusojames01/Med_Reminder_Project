import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router'; // <--- IMPORT ITO
import { useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import { Button, TextInput } from 'react-native-paper';

// FIREBASE IMPORTS
import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from "../../firebaseconfig";

export default function LoginForm() { // <--- Wala nang { navigation } dito
  const router = useRouter(); // <--- Gamitin ang router hook
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hidePassword, setHidePassword] = useState(true);
  const [loading, setLoading] = useState(false);

  // --- TINANGGAL NA ANG USELAYOUTEFFECT ---
  // Ang header settings ay nasa loob na ng return (Stack.Screen)

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert("Error", "Please enter both email and password");
      return;
    }

    setLoading(true);

    try {
      // Login using Auth
      const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
      const user = userCredential.user;

      // Fetch Firestore user data
      const docSnap = await getDoc(doc(db, "Users", user.uid));

      if (!docSnap.exists()) {
        Alert.alert("Error", "User data not found.");
        setLoading(false);
        return;
      }

      const userData = docSnap.data();

      // Role-based redirection (USING ROUTER.REPLACE)
      // Note: Siguraduhing tama ang spelling ng folders mo (e.g., Gaurdian vs Guardian)
      switch (userData.role) {
        case "Doctor":
          router.replace({ pathname: "/Doctor/doctor_homepage", params: { userID: user.uid } });
          break;
        case "Guardian":
          // Check mo kung 'Gaurdian' or 'Guardian' ang folder name mo
          router.replace({ pathname: "/Gaurdian/guardian_homepage", params: { userID: user.uid } });
          break;
        case "Patient":
          router.replace({ pathname: "/Patient/patient_homepage", params: { userID: user.uid } });
          break;
        default:
          Alert.alert("Error", "Unknown Role");
      }

    } catch (error) {
      console.error("Login error:", error);
      Alert.alert("Login Error", "Invalid email or password.");
    }

    setLoading(false);
  };

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === "ios" ? "padding" : "height"} 
      style={{flex:1}}
    >
      {/* DITO NA ANG HEADER SETTINGS PARA IWAS CRASH */}
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView 
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        
        {/* LOGO */}
        <View style={styles.logoContainer}>
          <View style={styles.logoCircle}>
            <Ionicons name="medkit" size={60} color="#4A90E2" />
          </View>
        </View>

        <Text style={styles.title}>Medication Reminder</Text>
        <Text style={styles.subtitle}>Sign in to continue</Text>

        {/* Email */}
        <TextInput
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          style={styles.input}
          autoCapitalize="none"
          disabled={loading}
          mode="outlined"
          theme={{ colors: { primary: '#4A90E2' } }}
        />

        {/* Password */}
        <TextInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={hidePassword}
          disabled={loading}
          mode="outlined"
          theme={{ colors: { primary: '#4A90E2' } }}
          right={
            <TextInput.Icon
              icon={hidePassword ? "eye" : "eye-off"}
              onPress={() => setHidePassword(!hidePassword)}
              color="gray"
            />
          }
          style={styles.input}
        />

        {/* LOGIN BUTTON */}
        <Button 
          mode="contained" 
          onPress={handleLogin} 
          style={styles.button}
          labelStyle={{ fontSize: 16, fontWeight: 'bold', paddingVertical: 5 }}
          loading={loading}
          disabled={loading}
          buttonColor="#4A90E2"
        >
          {loading ? "Logging in..." : "Login"}
        </Button>

        {/* SIGN UP */}
        <View style={styles.signupContainer}>
          <Text style={{color: '#666'}}>Dont have an account? </Text>
          {/* Palitan ang navigation.navigate ng router.push */}
          <TouchableOpacity onPress={() => router.push("/Accounts/roles")}> 
            <Text style={styles.signupText}>Sign Up</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 20,
    paddingTop: 60,
    justifyContent: 'center',
    backgroundColor: '#F4F7F9',
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 20,
  },
  logoCircle: {
    width: 120,
    height: 120,
    backgroundColor: 'white',
    borderRadius: 60,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#4A90E2',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    marginBottom: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    alignSelf: 'center',
    color: '#333',
    marginBottom: 5,
    textAlign: 'center'
  },
  subtitle: {
    fontSize: 16,
    alignSelf: 'center',
    color: '#777',
    marginBottom: 30,
  },
  input: {
    marginBottom: 15,
    backgroundColor: 'white',
  },
  button: {
    marginTop: 10,
    marginBottom: 20,
    borderRadius: 8,
    elevation: 2,
  },
  signupContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 10,
    marginBottom: 20
  },
  signupText: {
    color: '#4A90E2',
    fontWeight: 'bold',
  },
});