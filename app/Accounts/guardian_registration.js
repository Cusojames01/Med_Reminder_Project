import DateTimePicker from "@react-native-community/datetimepicker";
import * as ImagePicker from "expo-image-picker";
import { createUserWithEmailAndPassword } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { useState } from "react";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import { Button, RadioButton, TextInput } from "react-native-paper";
import { auth, db, storage } from "../../firebaseconfig";
// GENERATE GUARDIAN ID
function generateGuardianID() {
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `GAR-${randomPart}`;
}

export default function GuardianRegistrationForm({ navigation }) {
  // --- STATE FOR GUARDIAN ONLY ---
  const [guardian, setGuardian] = useState({
    fullName: "",
    email: "",
    address: "",
    password: "",
    contactNumber: "",
    profilePic: null,
    sex: "Male",
    dateOfBirth: null,
    relationship_to_patient: "", // Ito ang unique field ng Guardian
  });

  const [hidePassword, setHidePassword] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleChange = (field, value) => {
    setGuardian({ ...guardian, [field]: value });
  };

  // --- 1. PICK IMAGE ---
  const pickImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission Denied", "Gallery access is required.");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], // Fixed
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
      });

      if (!result.canceled) {
        setGuardian({ ...guardian, profilePic: result.assets[0].uri });
      }
    } catch (error) {
      console.log("Picker Error:", error);
    }
  };

  // --- 2. UPLOAD IMAGE ---
  const uploadImageToFirebase = async (uri, guardianId) => {
    try {
      const response = await fetch(uri);
      const blob = await response.blob();
      
      const filename = `${guardianId}_${Date.now()}.jpg`;
      const storageRef = ref(storage, `guardian_profiles/${filename}`);
      
      await uploadBytes(storageRef, blob);
      const downloadURL = await getDownloadURL(storageRef);
      return downloadURL;
    } catch (error) {
      console.log("Upload Error:", error);
      return null; 
    }
  };

  const handleDateChange = (event, selectedDate) => {
    setShowDatePicker(false);
    if (selectedDate) {
      setGuardian({ ...guardian, dateOfBirth: selectedDate });
    }
  };

  // --- 3. REGISTER FUNCTION ---
  const handleRegister = async () => {
    const {
      fullName, email, password, contactNumber,
      profilePic, sex, dateOfBirth, relationship_to_patient, address,
    } = guardian;

    // Validation (Check kung may kulang)
    if (!fullName || !email || !password || !contactNumber || 
      !address || !profilePic || !relationship_to_patient || !dateOfBirth) {
      Alert.alert("Missing Fields", "Please complete all fields and select a picture.");
      return;
    }

    if (password.length < 6) {
      Alert.alert("Weak Password", "Password must be at least 6 characters.");
      return;
    }

    try {
      setLoading(true);

      // A. Create User in Auth
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;

      // B. Generate ID
      const GuardianID = generateGuardianID();

      // C. Upload Image
      let downloadURL = null;
      if (profilePic) {
        downloadURL = await uploadImageToFirebase(profilePic, GuardianID);
      }

      // D. Prepare Data
      const guardianData = {
        uid: user.uid,
        GuardianID,
        role: "Guardian", // Role is Guardian
        fullName,
        email,
        address,
        contactNumber,
        relationship_to_patient, // Unique Field
        profilePic: downloadURL,
        sex,
        dateOfBirth: dateOfBirth.toISOString(),
        createdAt: new Date().toISOString(),
        isApproved: false,
      };

      // E. Save to Firestore
      await setDoc(doc(db, "Users", user.uid), guardianData);

      Alert.alert("Success", "Guardian account created!", [
        { text: "OK", onPress: () => navigation.navigate("login") },
      ]);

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
          <Text style={styles.title}>Guardian Registration</Text>

          {/* Image Picker */}
          <TouchableOpacity onPress={pickImage} style={styles.imagePicker}>
            {guardian.profilePic ? (
              <Image source={{ uri: guardian.profilePic }} style={styles.image} />
            ) : (
              <Text style={styles.imgtext}>Select Profile Picture</Text>
            )}
          </TouchableOpacity>

          <TextInput
            label="Full Name"
            value={guardian.fullName}
            onChangeText={(t) => handleChange("fullName", t)}
            style={styles.input}
          />

          <TextInput
            label="Address"
            value={guardian.address}
            onChangeText={(t) => handleChange("address", t)}
            style={styles.input}
          />

          <TextInput
            label="Email"
            value={guardian.email}
            onChangeText={(t) => handleChange("email", t)}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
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
          />

          <TextInput
            label="Contact Number"
            value={guardian.contactNumber}
            onChangeText={(t) => handleChange("contactNumber", t)}
            style={styles.input}
            keyboardType="phone-pad"
          />

          {/* Sex */}
          <View style={{ marginVertical: 10 }}>
            <Text>Sex:</Text>
            <RadioButton.Group
              onValueChange={(v) => handleChange("sex", v)}
              value={guardian.sex}
            >
              <View style={styles.radioRow}>
                <RadioButton value="Male" />
                <Text>Male</Text>
                <RadioButton value="Female" />
                <Text>Female</Text>
              </View>
            </RadioButton.Group>
          </View>

          {/* DOB Picker */}
          <TouchableOpacity
            onPress={() => setShowDatePicker(true)}
            style={styles.datePicker}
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
    paddingBottom: 50, // Tinaasan para hindi matakpan ng Android nav bar
    backgroundColor: "white",
    borderTopWidth: 1,
    borderTopColor: "#ddd",
    elevation: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: "bold",
    alignSelf: "center",
    marginBottom: 20,
    color: "#3b5998",
  },
  imagePicker: {
    alignSelf: "center",
    marginBottom: 20,
    width: 120,
    height: 120,
    backgroundColor: "#ddd",
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 60,
  },
  image: {
    width: "100%",
    height: "100%",
    borderRadius: 60,
  },
  input: {
    marginBottom: 20,
    backgroundColor: "white",
  },
  radioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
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
  imgtext: {
    color: "#777",
  },
});