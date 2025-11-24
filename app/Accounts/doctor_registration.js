import DateTimePicker from "@react-native-community/datetimepicker";
import { Stack, useRouter } from "expo-router"; // <--- 1. IMPORT useRouter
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
import { auth, db } from "../../firebaseconfig";

function generateDoctorID() {
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `DOC-${randomPart}`;
}

// 2. REMOVE { navigation } prop
export default function DoctorRegistrationForm() { 
  const router = useRouter(); // <--- 3. INITIALIZE router

  const [doctor, setDoctor] = useState({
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

  const handleRegister = async () => {
    const {
      fullName, email, password, specialization, contactNumber,
      sex, licenseNumber, dateOfBirth, hospital, address,
    } = doctor;

    if (!fullName || !email || !password || !specialization || !contactNumber ||
      !address || !licenseNumber || !hospital || !dateOfBirth) {
      Alert.alert("Missing Fields", "Please complete all fields.");
      return;
    }

    if (password.length < 6) {
      Alert.alert("Weak Password", "Password must be at least 6 characters long.");
      return;
    }

    try {
      setLoading(true);
      
      const DoctorID = generateDoctorID();
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const user = userCredential.user;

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
        profilePic: null, 
        sex,
        dateOfBirth: dateOfBirth.toISOString(),
        hospital: hospital.trim(),
        createdAt: new Date().toISOString(),
        isApproved: false,
      };

      await setDoc(doc(db, "Users", user.uid), doctorData);

      Alert.alert("🎉 Success", "Doctor account created successfully!", [
        { 
          text: "OK", 
          // 4. USE router.replace instead of navigation.navigate
          onPress: () => router.replace("/Accounts/login") 
        },
      ]);

      setDoctor({
        address: "", fullName: "", email: "", password: "", specialization: "",
        contactNumber: "", profilePic: null, sex: "Male", licenseNumber: "",
        dateOfBirth: null, hospital: "",
      });
      
    } catch (error) {
      console.log("❌ Registration Error:", error);
      let errorMessage = "Registration failed.";
      if (error.code === 'auth/email-already-in-use') errorMessage = "Email already in use.";
      Alert.alert("Error", errorMessage);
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
          <Text style={styles.title}>Doctor Registration</Text>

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
});