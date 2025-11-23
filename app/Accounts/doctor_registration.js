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

  // --- FIXED IMAGE PICKER ---
  const pickImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission Denied", "Gallery access is required.");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], // ✅ FIXED: Use MediaTypeOptions
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
      });

      if (!result.canceled) {
        setDoctor({ ...doctor, profilePic: result.assets[0].uri });
      }
    } catch (error) {
      console.log("Picker Error:", error);
      Alert.alert("Error", "Failed to pick image");
    }
  };

  // --- FIXED UPLOAD FUNCTION (SIMPLIFIED & RELIABLE) ---
const uploadImageToFirebase = async (uri, userID) => {
  try {
    console.log("🔄 Starting image upload...");
    console.log("📍 URI:", uri);
    console.log("👤 User ID:", userID);
    
    // For React Native, we need to handle the blob differently
    const response = await fetch(uri);
    const blob = await response.blob();
    
    console.log("✅ Blob created");
    console.log("📊 Blob size:", blob.size);
    console.log("📊 Blob type:", blob.type);
    
    // Simpler path that matches our storage rules
    const timestamp = Date.now();
    const filename = `doctor_profiles/${userID}_${timestamp}.jpg`;
    
    console.log("📁 Upload path:", filename);
    
    // Create storage reference
    const storageRef = ref(storage, filename);
    
    // Set metadata to ensure it's treated as an image
    const metadata = {
      contentType: 'image/jpeg',
      customMetadata: {
        uploadedBy: userID,
        uploadedAt: new Date().toISOString()
      }
    };
    
    console.log("📤 Uploading to Firebase Storage...");
    
    // Upload with metadata
    const snapshot = await uploadBytes(storageRef, blob, metadata);
    
    console.log("✅ Upload successful!");
    console.log("📦 Snapshot metadata:", snapshot.metadata);
    
    // Get download URL
    const downloadURL = await getDownloadURL(snapshot.ref);
    console.log("🌐 Download URL:", downloadURL);
    
    // Clean up blob
    blob.close();
    
    return downloadURL;
    
  } catch (error) {
    console.log("❌ Upload Error:");
    console.log("   Code:", error.code);
    console.log("   Message:", error.message);
    console.log("   Full error:", JSON.stringify(error, null, 2));
    
    // Check if it's a permissions error
    if (error.code === 'storage/unauthorized') {
      console.log("🔒 This is a permissions error - check Firebase Storage Rules");
    }
    
    throw error;
  }
};

  const handleDateChange = (event, selectedDate) => {
    setShowDatePicker(false);
    if (selectedDate) {
      setDoctor({ ...doctor, dateOfBirth: selectedDate });
    }
  };

  // --- FIXED REGISTER FUNCTION ---
  const handleRegister = async () => {
    const {
      fullName, email, password, specialization, contactNumber,
      profilePic, sex, licenseNumber, dateOfBirth, hospital, address,
    } = doctor;

    // Validation
    if (!fullName || !email || !password || !specialization || !contactNumber ||
      !address || !profilePic || !licenseNumber || !hospital || !dateOfBirth) {
      Alert.alert("Missing Fields", "Please complete all fields and select a picture.");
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

      // 3. Upload Image with better error handling
      let downloadURL = null;
      try {
        if (profilePic) {
          console.log("🖼️ Attempting image upload...");
          downloadURL = await uploadImageToFirebase(profilePic, user.uid);
          console.log("✅ Image uploaded successfully:", downloadURL);
        }
      } catch (uploadError) {
        console.log("⚠️ Image upload failed, continuing without image:", uploadError);
        // Continue registration even if image upload fails
        downloadURL = null;
      }

      // 4. Prepare data for Firestore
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
        profilePic: downloadURL, // This will be null if upload failed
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

      Alert.alert("🎉 Success", "Doctor account created successfully!", [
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
        case 'storage/unknown':
          errorMessage = "Image upload failed, but account was created. You can update your profile picture later.";
          break;
        case 'permission-denied':
          errorMessage = "Database permission error. Please contact support.";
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

          <TouchableOpacity onPress={pickImage} style={styles.imagePicker}>
            {doctor.profilePic ? (
              <Image source={{ uri: doctor.profilePic }} style={styles.image} />
            ) : (
              <Text style={styles.imgtext}>Select Profile Picture</Text>
            )}
          </TouchableOpacity>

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
  imagePicker: { 
    alignSelf: "center", 
    marginBottom: 20, 
    width: 120, 
    height: 120, 
    backgroundColor: "#ddd", 
    justifyContent: "center", 
    alignItems: "center", 
    borderRadius: 60 
  },
  image: { width: "100%", height: "100%", borderRadius: 60 },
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
  imgtext: { color: "#777" },
});