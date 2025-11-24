import DateTimePicker from "@react-native-community/datetimepicker";
import { Stack, useRouter } from "expo-router"; // <--- 1. IMPORT
import { useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import { Button, RadioButton, TextInput } from "react-native-paper";

// FIREBASE IMPORTS
import { createUserWithEmailAndPassword } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { auth, db } from "../../firebaseconfig";

// GENERATE GUARDIAN ID
function generateGuardianID() {
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `GAR-${randomPart}`;
}

// 2. REMOVED { navigation } prop
export default function GuardianRegistrationForm() {
  const router = useRouter(); // <--- 3. INITIALIZE router

  // --- STATE ---
  const [guardian, setGuardian] = useState({
    fullName: "",
    email: "",
    address: "",
    password: "",
    contactNumber: "",
    profilePic: null, 
    sex: "Male",
    dateOfBirth: null,
    relationship_to_patient: "",
  });

  const [hidePassword, setHidePassword] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleChange = (field, value) => {
    setGuardian({ ...guardian, [field]: value });
  };

  const handleDateChange = (event, selectedDate) => {
    setShowDatePicker(false);
    if (selectedDate) {
      setGuardian({ ...guardian, dateOfBirth: selectedDate });
    }
  };

  // --- REGISTER FUNCTION ---
  const handleRegister = async () => {
    const {
      fullName, email, password, contactNumber,
      sex, dateOfBirth, relationship_to_patient, address,
    } = guardian;

    // Validation
    if (!fullName || !email || !password || !contactNumber || 
      !address || !relationship_to_patient || !dateOfBirth) {
      Alert.alert("Missing Fields", "Please complete all required fields.");
      return;
    }

    if (password.length < 6) {
      Alert.alert("Weak Password", "Password must be at least 6 characters.");
      return;
    }

    try {
      setLoading(true);

      // A. Create User in Auth
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const user = userCredential.user;

      // B. Generate ID
      const GuardianID = generateGuardianID();

      // C. Prepare Data
      const guardianData = {
        uid: user.uid,
        GuardianID,
        role: "Guardian",
        fullName: fullName.trim(),
        email: email.trim(),
        address: address.trim(),
        contactNumber: contactNumber.trim(),
        relationship_to_patient: relationship_to_patient.trim(),
        profilePic: null, 
        sex,
        dateOfBirth: dateOfBirth.toISOString(),
        createdAt: new Date().toISOString(),
        isApproved: false,
      };

      // D. Save to Firestore
      await setDoc(doc(db, "Users", user.uid), guardianData);

      Alert.alert("Success", "Guardian account created!", [
        { 
          text: "OK", 
          // 4. USE router.replace
          onPress: () => router.replace("/Accounts/login") 
        },
      ]);

      // Reset Form
      setGuardian({
        fullName: "", email: "", address: "", password: "",
        contactNumber: "", profilePic: null, sex: "Male",
        dateOfBirth: null, relationship_to_patient: "",
      });

    } catch (error) {
      console.log("Error:", error);
      let msg = "Registration failed.";
      if (error.code === 'auth/email-already-in-use') msg = "Email already used.";
      Alert.alert("Error", msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* Optional: Hide Header */}
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.mainContainer}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.title}>Guardian Registration</Text>

          <TextInput
            label="Full Name"
            value={guardian.fullName}
            onChangeText={(t) => handleChange("fullName", t)}
            style={styles.input}
            disabled={loading}
          />

          <TextInput
            label="Address"
            value={guardian.address}
            onChangeText={(t) => handleChange("address", t)}
            style={styles.input}
            disabled={loading}
          />

          <TextInput
            label="Email"
            value={guardian.email}
            onChangeText={(t) => handleChange("email", t)}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
            disabled={loading}
          />

          <TextInput
            label="Password"
            value={guardian.password}
            onChangeText={(t) => handleChange("password", t)}
            secureTextEntry={hidePassword}
            right={
              <TextInput.Icon
                icon={hidePassword ? "eye" : "eye-off"}
                onPress={() => setHidePassword(!hidePassword)}
              />
            }
            style={styles.input}
            disabled={loading}
          />

          <TextInput
            label="Contact Number"
            value={guardian.contactNumber}
            onChangeText={(t) => handleChange("contactNumber", t)}
            style={styles.input}
            keyboardType="phone-pad"
            disabled={loading}
          />

          {/* Sex */}
          <View style={{ marginVertical: 10 }}>
            <Text>Sex:</Text>
            <RadioButton.Group
              onValueChange={(v) => handleChange("sex", v)}
              value={guardian.sex}
            >
              <View style={styles.radioRow}>
                <View style={{flexDirection:'row', alignItems:'center'}}>
                  <RadioButton value="Male" disabled={loading} /><Text>Male</Text>
                </View>
                <View style={{flexDirection:'row', alignItems:'center', marginLeft: 15}}>
                  <RadioButton value="Female" disabled={loading} /><Text>Female</Text>
                </View>
              </View>
            </RadioButton.Group>
          </View>

          {/* DOB Picker */}
          <TouchableOpacity
            onPress={() => setShowDatePicker(true)}
            style={styles.datePicker}
            disabled={loading}
          >
            <Text>
              Date of Birth:{" "}
              {guardian.dateOfBirth
                ? guardian.dateOfBirth.toDateString()
                : "Select Date"}
            </Text>
          </TouchableOpacity>

          {showDatePicker && (
            <DateTimePicker
              value={guardian.dateOfBirth || new Date()}
              onChange={handleDateChange}
              mode="date"
              maximumDate={new Date()}
            />
          )}

          {/* UNIQUE FIELD FOR GUARDIAN */}
          <TextInput
            label="Relationship to Patient"
            value={guardian.relationship_to_patient}
            onChangeText={(t) => handleChange("relationship_to_patient", t)}
            style={styles.input}
            disabled={loading}
          />

          <View style={{ height: 100 }} />
        </ScrollView>

        {/* Footer Area */}
        <View style={styles.footer}>
          <Button
            mode="contained"
            style={styles.button}
            loading={loading}
            disabled={loading}
            onPress={handleRegister}
          >
            {loading ? "Creating Account..." : "Register"}
          </Button>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: "#f0f4f7",
  },
  scrollContent: {
    padding: 20,
    paddingTop: 40,
  },
  footer: {
    padding: 20,
    paddingBottom: Platform.OS === "ios" ? 40 : 60,
    backgroundColor: "white",
    borderTopWidth: 1,
    borderTopColor: "#ddd",
    elevation: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    alignSelf: "center",
    marginBottom: 30,
    color: "#3b5998",
  },
  input: {
    marginBottom: 20,
    backgroundColor: "white",
  },
  radioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 5
  },
  datePicker: {
    padding: 15,
    backgroundColor: "white",
    marginBottom: 20,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: "#ccc",
  },
  button: {
    paddingVertical: 8,
    width: "100%",
  },
});