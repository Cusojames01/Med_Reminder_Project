import DateTimePicker from "@react-native-community/datetimepicker";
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

// GENERATE PATIENT ID (PAT-XXXXXX)
function generatePatientID() {
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `PAT-${randomPart}`;
}

export default function PatientRegistrationForm({ navigation }) {
  // --- STATE ---
  const [patient, setPatient] = useState({
    fullName: "",
    email: "",
    address: "",
    password: "",
    contactNumber: "",
    profilePic: null, 
    sex: "Male",
    dateOfBirth: null,
    medical_condition: "", // Pinalitan ang relationship ng medical_condition base sa screenshot
  });

  const [hidePassword, setHidePassword] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleChange = (field, value) => {
    setPatient({ ...patient, [field]: value });
  };

  const handleDateChange = (event, selectedDate) => {
    setShowDatePicker(false);
    if (selectedDate) {
      setPatient({ ...patient, dateOfBirth: selectedDate });
    }
  };

  // --- REGISTER FUNCTION ---
  const handleRegister = async () => {
    // 1. EXTRACT DATA
    const {
      fullName, email, password, contactNumber,
      sex, dateOfBirth, medical_condition, address,
    } = patient;

    // 2. VALIDATION
    if (!fullName || !email || !password || !contactNumber || 
      !address || !medical_condition || !dateOfBirth) {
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

      // B. Generate ID (PAT-XXXXXX)
      const customID = generatePatientID();

      // C. Prepare Data (Matching the Screenshot structure)
      const patientData = {
        uid: user.uid,
        customID: customID,      // Base sa screenshot: customID
        role: "Patient",         // Base sa screenshot: role is Patient
        fullName: fullName.trim(),
        email: email.trim(),
        address: address.trim(),
        contactNumber: contactNumber.trim(),
        medical_condition: medical_condition.trim(), // Base sa screenshot
        profilePic: null,        // Null muna gaya ng dati
        sex,
        dateOfBirth: dateOfBirth.toISOString(),
        createdAt: new Date().toISOString(),
        isApproved: false,       // Base sa screenshot: false
      };

      // D. Save to Firestore
      await setDoc(doc(db, "Users", user.uid), patientData);

      Alert.alert("Success", "Patient account created!", [
        { text: "OK", onPress: () => navigation.navigate("login") },
      ]);

      // Reset Form
      setPatient({
        fullName: "", email: "", address: "", password: "",
        contactNumber: "", profilePic: null, sex: "Male",
        dateOfBirth: null, medical_condition: "",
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
      <View style={styles.mainContainer}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.title}>Patient Registration</Text>

          <TextInput
            label="Full Name"
            value={patient.fullName}
            onChangeText={(t) => handleChange("fullName", t)}
            style={styles.input}
            disabled={loading}
          />

          <TextInput
            label="Address"
            value={patient.address}
            onChangeText={(t) => handleChange("address", t)}
            style={styles.input}
            disabled={loading}
          />

          <TextInput
            label="Email"
            value={patient.email}
            onChangeText={(t) => handleChange("email", t)}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
            disabled={loading}
          />

          <TextInput
            label="Password"
            value={patient.password}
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
            value={patient.contactNumber}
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
              value={patient.sex}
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
              {patient.dateOfBirth
                ? patient.dateOfBirth.toDateString()
                : "Select Date"}
            </Text>
          </TouchableOpacity>

          {showDatePicker && (
            <DateTimePicker
              value={patient.dateOfBirth || new Date()}
              onChange={handleDateChange}
              mode="date"
              maximumDate={new Date()}
            />
          )}

          {/* UNIQUE FIELD FOR PATIENT: Medical Condition */}
          <TextInput
            label="Medical Condition"
            placeholder="e.g. Hypertension, Diabetes, None"
            value={patient.medical_condition}
            onChangeText={(t) => handleChange("medical_condition", t)}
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