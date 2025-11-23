import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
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
} from 'react-native';
import { Button, RadioButton, TextInput } from 'react-native-paper';

// FIREBASE IMPORTS (Importante ito!)
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from "../../firebaseconfig";
export default function RegistrationForm({ route, navigation }) {
  // Kunin ang role (Patient, Doctor, etc.) mula sa navigation params
  // Default to 'Patient' kung walang naipasa
  const role = route.params?.role || 'Patient';

  const [user, setUser] = useState({
    fullName: '',
    email: '',
    password: '',
    contactNumber: '',
    profilePic: null,
    sex: 'Male',
    dateOfBirth: null,
    // Specific fields
    medical_condition: '',
    address: '',
    specialization: '',
    licenseNumber: '',
    relationship: '',
    patientID: ''
  });

  const [hidePassword, setHidePassword] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleChange = (field, value) => setUser({ ...user, [field]: value });

  // --- 1. PICK IMAGE (Fixed) ---
  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], // Fixed format
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
      });
      if (!result.canceled) setUser({ ...user, profilePic: result.assets[0].uri });
    } catch (error) {
      console.log("Picker Error:", error);
    }
  };

  // --- 2. UPLOAD IMAGE TO STORAGE ---
  const uploadImageToFirebase = async (uri, customID) => {
    try {
      const response = await fetch(uri);
      const blob = await response.blob();
      
      const filename = `${customID}_${Date.now()}.jpg`;
      const storageRef = ref(storage, `profile_pictures/${filename}`);
      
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
      setUser({ ...user, dateOfBirth: selectedDate });
    }
  };

  // Generate Custom ID based on Role (e.g., PAT-12345, DOC-12345)
  const generateID = () => {
    const prefix = role.substring(0, 3).toUpperCase();
    const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `${prefix}-${randomPart}`;
  };

  // --- 3. REGISTER FUNCTION ---
  const handleRegister = async () => {
    // Basic Validation
    if (!user.fullName || !user.email || !user.password || !user.contactNumber || !user.profilePic) {
      Alert.alert('Error', 'Please fill in all required fields and select a profile picture');
      return;
    }

    setLoading(true);

    try {
      // A. Create Auth User
      const userCredential = await createUserWithEmailAndPassword(auth, user.email, user.password);
      const authUser = userCredential.user;

      // B. Generate Custom ID (for display purposes)
      const customID = generateID();

      // C. Upload Image
      let downloadURL = null;
      if (user.profilePic) {
        downloadURL = await uploadImageToFirebase(user.profilePic, customID);
      }

      // D. Prepare Data based on Role
      const baseData = {
        uid: authUser.uid, // Link to Auth
        customID: customID,
        role: role,
        fullName: user.fullName,
        email: user.email,
        contactNumber: user.contactNumber,
        profilePic: downloadURL,
        createdAt: new Date().toISOString(),
        isApproved: false, // Default for everyone
      };

      let specificData = {};

      if (role === 'Patient') {
        specificData = {
          address: user.address,
          medical_condition: user.medical_condition,
          sex: user.sex,
          dateOfBirth: user.dateOfBirth ? user.dateOfBirth.toISOString() : null,
        };
      } else if (role === 'Doctor') {
        specificData = {
          specialization: user.specialization,
          licenseNumber: user.licenseNumber,
        };
      } else if (role === 'Guardian') {
        specificData = {
          relationship: user.relationship,
          patientID: user.patientID,
        };
      }

      // E. Save to Firestore
      await setDoc(doc(db, "Users", authUser.uid), {
        ...baseData,
        ...specificData
      });

      Alert.alert('Success', `${role} registered successfully!`, [
        { text: 'OK', onPress: () => navigation.navigate('login') }
      ]);

      // Reset Form
      setUser({
        fullName: '', email: '', password: '', contactNumber: '', profilePic: null,
        sex: 'Male', dateOfBirth: null, medical_condition: '', address: '', specialization: '', licenseNumber: '', relationship: '', patientID: ''
      });

    } catch (error) {
      console.error("Registration Error:", error);
      let msg = "Failed to register user";
      if (error.code === 'auth/email-already-in-use') msg = "Email already in use.";
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.mainContainer}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.title}>{role} Registration</Text>

          <TouchableOpacity onPress={pickImage} style={styles.imagePicker}>
            {user.profilePic ? 
              <Image source={{ uri: user.profilePic }} style={styles.image} /> : 
              <Text style={{color: '#666'}}>Select Profile Picture</Text>
            }
          </TouchableOpacity>

          <TextInput label="Full Name" value={user.fullName} onChangeText={text => handleChange('fullName', text)} style={styles.input} />
          <TextInput label="Email" value={user.email} onChangeText={text => handleChange('email', text)} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
          <TextInput 
            label="Password" 
            value={user.password} 
            onChangeText={text => handleChange('password', text)} 
            secureTextEntry={hidePassword} 
            right={<TextInput.Icon icon={hidePassword ? 'eye' : 'eye-off'} onPress={() => setHidePassword(!hidePassword)} />} 
            style={styles.input} 
          />
          <TextInput label="Contact Number" value={user.contactNumber} onChangeText={text => handleChange('contactNumber', text)} keyboardType="phone-pad" style={styles.input} />

          {/* --- PATIENT SPECIFIC FIELDS --- */}
          {role === 'Patient' && <>
            <TextInput label="Address" value={user.address} onChangeText={text => handleChange('address', text)} style={styles.input} />
            <TextInput label="Medical Condition" value={user.medical_condition} onChangeText={text => handleChange('medical_condition', text)} style={styles.input} />
            
            <View style={{ marginVertical: 10 }}>
              <Text>Sex:</Text>
              <RadioButton.Group onValueChange={value => handleChange('sex', value)} value={user.sex}>
                <View style={styles.radioRow}>
                  <RadioButton value="Male" /><Text>Male</Text>
                  <RadioButton value="Female" /><Text>Female</Text>
                </View>
              </RadioButton.Group>
            </View>
            
            <TouchableOpacity onPress={() => setShowDatePicker(true)} style={styles.datePicker}>
              <Text>Date of Birth: {user.dateOfBirth ? user.dateOfBirth.toDateString() : 'Select Date'}</Text>
            </TouchableOpacity>
            {showDatePicker && <DateTimePicker value={user.dateOfBirth || new Date()} mode="date" display="default" maximumDate={new Date()} onChange={handleDateChange} />}
          </>}

          {/* --- DOCTOR SPECIFIC FIELDS --- */}
          {role === 'Doctor' && <>
            <TextInput label="Specialization" value={user.specialization} onChangeText={text => handleChange('specialization', text)} style={styles.input} />
            <TextInput label="License Number" value={user.licenseNumber} onChangeText={text => handleChange('licenseNumber', text)} style={styles.input} />
          </>}

          {/* --- GUARDIAN SPECIFIC FIELDS --- */}
          {role === 'Guardian' && <>
            <TextInput label="Relationship to Patient" value={user.relationship} onChangeText={text => handleChange('relationship', text)} style={styles.input} />
            <TextInput label="Patient ID (Optional)" value={user.patientID} onChangeText={text => handleChange('patientID', text)} style={styles.input} />
          </>}

          <View style={{ height: 80 }} />
        </ScrollView>

        {/* Footer Button */}
        <View style={styles.footer}>
          <Button 
            mode="contained" 
            onPress={handleRegister} 
            style={styles.button}
            loading={loading}
            disabled={loading}
          >
            {loading ? 'Creating Account...' : 'Register'}
          </Button>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: '#f0f4f7',
  },
  scrollContent: {
    padding: 20,
    paddingTop: 40,
  },
  footer: {
    padding: 20,
    paddingBottom: 50, // Tinaasan para sa Android home buttons
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderTopColor: '#ddd',
    elevation: 10,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    alignSelf: 'center',
    marginBottom: 20,
    color: '#3b5998'
  },
  imagePicker: {
    alignSelf: 'center',
    marginBottom: 20,
    width: 120,
    height: 120,
    backgroundColor: '#ddd',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 60
  },
  image: {
    width: '100%',
    height: '100%',
    borderRadius: 60
  },
  input: {
    marginBottom: 20,
    backgroundColor: 'white'
  },
  button: {
    paddingVertical: 8,
    width: '100%'
  },
  radioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  datePicker: {
    padding: 15,
    backgroundColor: 'white',
    marginBottom: 20,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: '#ccc'
  },
});