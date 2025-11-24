import DateTimePicker from "@react-native-community/datetimepicker";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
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
import { auth, db } from "../../firebaseconfig"; // Removed storage import

function generateDoctorID() {
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `DOC-${randomPart}`;
}

export default function DoctorRegistrationForm({ navigation }) {
  const [doctor, setDoctor] = useState({
    address: "",
    fullName: "",
    email: "",
    password: "",
    specialization: "",
    contactNumber: "",
    profilePic: null, // Kept as null, will be updated later in homepage
    sex: "Male",
    licenseNumber: "",
    dateOfBirth: null,
    hospital: "",
  });

  const [hidePassword, setHidePassword] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleChange = (field, value) => {
    setDoctor({ ...doctor, [field]: value });
  };

  const handleDateChange = (event, selectedDate) => {
    setShowDatePicker(false);
    if (selectedDate) {
      setDoctor({ ...doctor, dateOfBirth: selectedDate });
    }
  };

  // --- FIXED REGISTER FUNCTION (No Image Upload) ---
  const handleRegister = async () => {
    const {
      fullName, email, password, specialization, contactNumber,
      sex, licenseNumber, dateOfBirth, hospital, address,
    } = doctor;

    // Validation (Removed profilePic check)
    if (!fullName || !email || !password || !specialization || !contactNumber ||
      !address || !licenseNumber || !hospital || !dateOfBirth) {
      Alert.alert("Missing Fields", "Please complete all fields.");
      return;
    }

    // Password validation
    if (password.length < 6) {
      Alert.alert("Weak Password", "Password must be at least 6 characters long.");
      return;
    }

    try {
      setLoading(true);
      console.log("🚀 Starting registration process...");

      // 1. Generate Doctor ID first
      const DoctorID = generateDoctorID();
      console.log("🆔 Generated Doctor ID:", DoctorID);

      // 2. Create Firebase Auth User
      console.log("👤 Creating auth user...");
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const user = userCredential.user;
      console.log("✅ Auth user created:", user.uid);

      // 4. Prepare data for Firestore (profilePic is null)
      const doctorData = {
        uid: user.uid,
        DoctorID,
        role: "Doctor",
        fullName: fullName.trim(),
        email: email.trim(),
        address: address.trim(),
        licenseNumber: licenseNumber.trim(),
        specialization: specialization.trim(),
        contactNumber: contactNumber.trim(),
        profilePic: null, // Set to null initially
        sex,
        dateOfBirth: dateOfBirth.toISOString(),
        hospital: hospital.trim(),
        createdAt: new Date().toISOString(),
        isApproved: false,
      };

      console.log("💾 Saving to Firestore...", doctorData);

      // 5. Save to Firestore
      await setDoc(doc(db, "Users", user.uid), doctorData);
      console.log("✅ Successfully saved to Firestore");

      Alert.alert("🎉 Success", "Doctor account created successfully! You can add a profile picture later from your homepage.", [
        { 
          text: "OK", 
          onPress: () => navigation.navigate("login") // Make sure this matches your login screen name
        },
      ]);

      // Reset form
      setDoctor({
        address: "",
        fullName: "",
        email: "",
        password: "",
        specialization: "",
        contactNumber: "",
        profilePic: null,
        sex: "Male",
        licenseNumber: "",
        dateOfBirth: null,
        hospital: "",
      });
      
    } catch (error) {
      console.log("❌ Registration Error:", error);
      
      let errorMessage = "Registration failed. Please try again.";
      
      // Handle specific error codes
      switch (error.code) {
        case 'auth/email-already-in-use':
          errorMessage = "This email is already registered. Please use a different email.";
          break;
        case 'auth/invalid-email':
          errorMessage = "Invalid email format.";
          break;
        case 'auth/weak-password':
          errorMessage = "Password should be at least 6 characters.";
          break;
        default:
          errorMessage = error.message || "Registration failed. Please try again.";
      }
      
      Alert.alert("Registration Error", errorMessage);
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
          <Text style={styles.title}>Doctor Registration</Text>

          {/* REMOVED IMAGE PICKER UI */}

          <TextInput 
            label="Full Name" 
            value={doctor.fullName} 
            onChangeText={(t) => handleChange("fullName", t)} 
            style={styles.input} 
            disabled={loading}
          />
          
          <TextInput 
            label="Address" 
            value={doctor.address} 
            onChangeText={(t) => handleChange("address", t)} 
            style={styles.input} 
            disabled={loading}
          />
          
          <TextInput 
            label="Email" 
            value={doctor.email} 
            onChangeText={(t) => handleChange("email", t)} 
            style={styles.input} 
            autoCapitalize="none" 
            keyboardType="email-address"
            disabled={loading}
          />
          
          <TextInput
            label="Password"
            value={doctor.password}
            onChangeText={(t) => handleChange("password", t)}
            secureTextEntry={hidePassword}
            right={<TextInput.Icon icon={hidePassword ? "eye" : "eye-off"} onPress={() => setHidePassword(!hidePassword)} />}
            style={styles.input}
            disabled={loading}
          />

          <TextInput 
            label="Specialization" 
            value={doctor.specialization} 
            onChangeText={(t) => handleChange("specialization", t)} 
            style={styles.input} 
            disabled={loading}
          />
          
          <TextInput 
            label="Contact Number" 
            value={doctor.contactNumber} 
            onChangeText={(t) => handleChange("contactNumber", t)} 
            style={styles.input} 
            keyboardType="phone-pad" 
            disabled={loading}
          />

          <View style={{ marginVertical: 10 }}>
            <Text>Sex:</Text>
            <RadioButton.Group onValueChange={(v) => handleChange("sex", v)} value={doctor.sex}>
              <View style={styles.radioRow}>
                <RadioButton value="Male" disabled={loading} />
                <Text>Male</Text>
                <RadioButton value="Female" disabled={loading} />
                <Text>Female</Text>
              </View>
            </RadioButton.Group>
          </View>

          <TextInput 
            label="License Number" 
            value={doctor.licenseNumber} 
            onChangeText={(t) => handleChange("licenseNumber", t)} 
            style={styles.input} 
            disabled={loading}
          />

          <TouchableOpacity onPress={() => setShowDatePicker(true)} style={styles.datePicker} disabled={loading}>
            <Text>Date of Birth: {doctor.dateOfBirth ? doctor.dateOfBirth.toDateString() : "Select Date"}</Text>
          </TouchableOpacity>

          {showDatePicker && (
            <DateTimePicker 
              value={doctor.dateOfBirth || new Date()} 
              onChange={handleDateChange} 
              mode="date" 
              maximumDate={new Date()} 
            />
          )}

          <TextInput 
            label="Hospital" 
            value={doctor.hospital} 
            onChangeText={(t) => handleChange("hospital", t)} 
            style={styles.input} 
            disabled={loading}
          />

          <View style={{ height: 100 }} />
        </ScrollView>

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
  mainContainer: { flex: 1, backgroundColor: "#f0f4f7" },
  scrollContent: { padding: 20, paddingTop: 40 },
  footer: { 
    padding: 20, 
    paddingBottom: Platform.OS === 'ios' ? 40 : 60, 
    backgroundColor: "white", 
    borderTopWidth: 1, 
    borderTopColor: "#ddd", 
    elevation: 10 
  },
  title: { fontSize: 28, fontWeight: "bold", alignSelf: "center", marginBottom: 20, color: "#3b5998" },
  // REMOVED imagePicker and image styles
  input: { marginBottom: 20, backgroundColor: "white" },
  radioRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  datePicker: { 
    padding: 15, 
    backgroundColor: "white", 
    marginBottom: 20, 
    borderRadius: 5, 
    borderWidth: 1, 
    borderColor: "#ccc" 
  },
  button: { paddingVertical: 8, width: "100%" },
  // REMOVED imgtext style
});