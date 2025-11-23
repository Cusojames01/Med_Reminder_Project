import { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Button, TextInput } from 'react-native-paper';

// FIREBASE IMPORTS
import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from "../../firebaseconfig";

export default function LoginForm({ navigation }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hidePassword, setHidePassword] = useState(true);
  const [loading, setLoading] = useState(false);

 const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert("Error", "Please enter both email and password");
      return;
    }

    setLoading(true);

    try {
      // 1. Check Auth (Verify Email & Pass)
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const user = userCredential.user; // Dito natin makukuha ang tamang UID

      // 2. Get User Data from Firestore
      const docRef = doc(db, "Users", user.uid);
      const docSnap = await getDoc(docRef);

      if (docSnap.exists()) {
        const userData = docSnap.data();
        
        Alert.alert("Welcome Back!", `Logged in as ${userData.fullName}`);

        // --- ITO ANG FIX NA GINAWA KO: ---
        // Pinalitan ko ang 'userData.DoctorID' ng 'user.uid'
        // Pinalitan ko ang 'userData.patientID' ng 'user.uid'
        // 'user.uid' ang susi para mahanap ang data sa kabilang screen.

        if (userData.role === "Doctor") {
          // Siguraduhin na 'doctor_homepage' nga ang pangalan sa Stack.Navigator mo sa App.js
          navigation.navigate("doctor_homepage", { userID: user.uid }); 
        } else if (userData.role === "Guardian") {
          navigation.navigate("guardian_homepage", { userID: user.uid });
        } else if (userData.role === "Patient") {
          navigation.navigate("patient_homepage", { userID: user.uid });
        } else {
          navigation.navigate("Home");
        }
      } else {
        Alert.alert("Error", "User data not found in database.");
      }

    } catch (error) {
      console.error("Login error:", error);
      Alert.alert("Login Error", "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Medication Reminder</Text>

      <TextInput
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        style={styles.input}
        autoCapitalize="none"
        disabled={loading}
      />

      <TextInput
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry={hidePassword}
        disabled={loading}
        right={
          <TextInput.Icon
            icon={hidePassword ? "eye" : "eye-off"}
            onPress={() => setHidePassword(!hidePassword)}
            color={hidePassword ? "gray" : "black"}
          />
        }
        style={styles.input}
      />

      <Button 
        mode="contained" 
        onPress={handleLogin} 
        style={styles.button}
        loading={loading}
        disabled={loading}
      >
        {loading ? "Logging in..." : "Login"}
      </Button>

      <TouchableOpacity onPress={() => Alert.alert("Forgot Password", "Functionality coming soon!")}>
        <Text style={styles.forgot}>Forgot Password?</Text>
      </TouchableOpacity>

      <View style={styles.signupContainer}>
        <Text>Dont have an account? </Text>
        <TouchableOpacity onPress={() => navigation.navigate("ChooseRole")}>
          <Text style={styles.signupText}>Sign Up</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
    backgroundColor: '#f0f4f7',
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    alignSelf: 'center',
    marginBottom: 40,
    color: '#3b5998',
  },
  input: {
    marginBottom: 20,
    backgroundColor: 'white',
  },
  button: {
    marginVertical: 10,
    padding: 5,
  },
  forgot: {
    textAlign: 'center',
    color: '#3b5998',
    marginVertical: 10,
  },
  signupContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 20,
  },
  signupText: {
    color: '#3b5998',
    fontWeight: 'bold',
  },
});