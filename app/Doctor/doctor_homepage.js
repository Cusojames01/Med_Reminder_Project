import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { deleteUser, signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc, getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { LineChart } from 'react-native-chart-kit';
import { auth, db, storage } from "../../firebaseconfig";
import SupplyCircle from './SupplyCircle';

// --- NOTIFICATION CONFIG ---
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

// --- HELPERS ---
const getTodayDateString = () => new Date().toISOString().split('T')[0]; 

function parseTime(timeString) {
  try {
    const formattedTime = timeString.replace(/\s/g, '').toUpperCase(); 
    const modifier = formattedTime.includes('PM') ? 'PM' : 'AM';
    const [hoursStr, minutesStr] = formattedTime.replace('AM', '').replace('PM', '').split(':');
    let hours = parseInt(hoursStr, 10);
    let minutes = parseInt(minutesStr, 10);
    if (isNaN(hours) || isNaN(minutes)) return null; 
    if (hours === 12 && modifier === 'AM') hours = 0; 
    else if (modifier === 'PM' && hours !== 12) hours += 12; 
    return { hour: hours, minute: minutes };
  } catch { return null; }
}

// --- COMPONENT ---
function ReminderItem({ item, onViewPress }) { 
  return (
    <View style={styles.reminderItemContainer}>
      <View style={styles.reminderInfoContainer}>
        <Text style={styles.reminderPatientName}>{item.patientName}</Text>
        <Text style={styles.reminderMedicine}>{item.medicine}</Text>
        <Text style={styles.reminderDosage}>{item.dosage}</Text>
      </View>
      <TouchableOpacity onPress={onViewPress} style={styles.viewButton}>
        <Text style={styles.viewButtonText}>View</Text>
      </TouchableOpacity>
    </View>
  );
}

// --- NEW IMAGE VIEWER MODAL ---
const ImageModal = ({ visible, imageUrl, onClose }) => {
    if (!imageUrl) return null;
    return (
        <Modal visible={visible} transparent={true} animationType="fade">
            <View style={imageModalStyles.overlay}>
                <TouchableOpacity style={imageModalStyles.closeButton} onPress={onClose}>
                    <Ionicons name="close-circle" size={30} color="white" />
                </TouchableOpacity>
                <Image 
                    source={{ uri: imageUrl }} 
                    style={imageModalStyles.fullImage} 
                    resizeMode="contain" 
                />
            </View>
        </Modal>
    );
};

export default function DoctorHome({ route, navigation }) {
  const { userID } = route.params;
  
  // --- STATES ---
  const [user, setUser] = useState(null);
  const [editUser, setEditUser] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [newProfilePic, setNewProfilePic] = useState(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [dropdownVisible, setDropdownVisible] = useState(false);
  const [loadingUser, setLoadingUser] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // NEW STATE: For viewing large image
  const [isImageViewerVisible, setIsImageViewerVisible] = useState(false);

  const [reminderModalVisible, setReminderModalVisible] = useState(false);
  const [allReminders, setAllReminders] = useState([]);
  const [filteredReminders, setFilteredReminders] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  
  const [viewModalVisible, setViewModalVisible] = useState(false);
  const [selectedReminder, setSelectedReminder] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [editingReminderId, setEditingReminderId] = useState(null);
  const [statsModalVisible, setStatsModalVisible] = useState(false);
  const [chartData, setChartData] = useState(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  
  const [newReminder, setNewReminder] = useState({
    patientId: '', medicine: '', dosage: '', supply: '', description: '',
  });
  const [times, setTimes] = useState(['']);

  // --- FETCH DATA ---
  const fetchData = useCallback(async () => {
    try {
      setLoadingUser(true);
      
      // 1. Doctor Profile
      const docRef = doc(db, "Users", userID);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const userData = docSnap.data();
        // Ang userData dito ay naglalaman na ng lahat ng fields mula sa database screenshot niyo
        setUser(userData);
        setEditUser(userData);
      } else {
        Alert.alert("Error", "User not found in database");
      }

      // 2. Reminders
      const q = query(collection(db, "Reminders"), where("doctorId", "==", userID));
      const querySnapshot = await getDocs(q);
      
      const batch = writeBatch(db);
      let hasUpdates = false;
      const today = getTodayDateString();
      const now = new Date();

      const reminderPromises = querySnapshot.docs.map(async (remDoc) => {
        const reminderData = remDoc.data();
        const reminderId = remDoc.id;
        let patientName = 'Unknown';
        let patientCustomId = 'N/A';

        if (reminderData.patientId) {
          try {
            const patientDoc = await getDoc(doc(db, "Users", reminderData.patientId));
            if (patientDoc.exists()) {
              const pData = patientDoc.data();
              patientName = pData.fullName;
              patientCustomId = pData.customID || pData.PatientID || 'N/A';
            }
          } catch (err) { console.log(err); }
        }

        // Auto-mark Missed
        let currentDosesTaken = reminderData.dosesTakenToday || {};
        if (currentDosesTaken.date !== today) {
              currentDosesTaken = { date: today };
              if (reminderData.times) reminderData.times.forEach(t => currentDosesTaken[t] = "Ongoing");
              batch.update(remDoc.ref, { dosesTakenToday: currentDosesTaken });
              hasUpdates = true;
        }

        if (reminderData.times) {
            reminderData.times.forEach(time => {
                let status = currentDosesTaken[time];
                if (status === 'Ongoing') {
                    const timeParts = parseTime(time);
                    if (timeParts) {
                        const scheduleTime = new Date();
                        scheduleTime.setHours(timeParts.hour, timeParts.minute, 0, 0);
                        const deadlineTime = new Date(scheduleTime.getTime() + 5 * 60000);
                        if (now > deadlineTime) {
                            currentDosesTaken[time] = "Missed";
                            batch.update(remDoc.ref, { [`dosesTakenToday.${time}`]: "Missed" });
                            hasUpdates = true;
                        }
                    }
                }
            });
        }

        return { id: reminderId, ...reminderData, dosesTakenToday: currentDosesTaken, patientName, patientCustomId };
      });

      const combinedReminders = await Promise.all(reminderPromises);
      if (hasUpdates) await batch.commit();

      setAllReminders(combinedReminders);
      setFilteredReminders(combinedReminders);
      
    } catch (error) { console.error("Fetch error:", error); } 
    finally { setLoadingUser(false); }
  }, [userID]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (searchQuery === '') setFilteredReminders(allReminders);
    else {
      const lowerCaseQuery = searchQuery.toLowerCase();
      const filtered = allReminders.filter(reminder =>
        reminder.patientName.toLowerCase().includes(lowerCaseQuery) ||
        reminder.medicine.toLowerCase().includes(lowerCaseQuery)
      );
      setFilteredReminders(filtered);
    }
  }, [searchQuery, allReminders]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await fetchData();
    setIsRefreshing(false);
  }, [fetchData]);

  // --- IMAGE VIEW HANDLER (Modified to use editUser) ---
  const handleViewImage = () => {
      // Check kung may profile pic at HINDI editing mode
      if (editUser?.profilePic && !isEditing) { 
          setIsImageViewerVisible(true);
      }
  };

  // --- IMAGE & PROFILE ---
  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions ? ImagePicker.MediaTypeOptions.Images : 'images',
        allowsEditing: true, aspect: [1, 1], quality: 0.5,
      });
      if (!result.canceled) {
        setNewProfilePic(result.assets[0].uri);
        setEditUser({ ...editUser, profilePic: result.assets[0].uri });
      }
    } catch (error) { console.log(error); Alert.alert("Error", "Could not pick image"); }
  };

  const uploadImageToFirebase = async (uri) => {
    if(!uri) return null;
    try {
      const blob = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.onload = function () { resolve(xhr.response); };
        xhr.onerror = function (e) { console.log(e); reject(new TypeError("Network request failed")); };
        xhr.responseType = "blob";
        xhr.open("GET", uri, true);
        xhr.send(null);
      });
      const filename = `doctor_profiles/${userID}_${Date.now()}.jpg`;
      const storageRef = ref(storage, filename);
      await uploadBytes(storageRef, blob);
      blob.close();
      return await getDownloadURL(storageRef);
    } catch (error) { console.error("Upload error:", error); return null; }
  };

  const handleSaveProfile = async () => { 
    setIsSaving(true);
    try {
      let updatedData = { ...editUser };
      if (newProfilePic) {
        const downloadURL = await uploadImageToFirebase(newProfilePic);
        if (downloadURL) updatedData.profilePic = downloadURL;
      }
      await updateDoc(doc(db, "Users", userID), updatedData);
      setUser(updatedData);
      setEditUser(updatedData); // Update editUser din para updated ang image sa modal
      setNewProfilePic(null);
      setIsEditing(false);
      Alert.alert("Success", "Profile updated successfully!");
    } catch (error) { console.log(error); Alert.alert("Error", "Failed to update profile"); } 
    finally { setIsSaving(false); }
  };

  const handleDeleteAccount = () => {
      Alert.alert("Delete Account", "This is permanent. Are you sure?", [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: async () => {
              try {
                  const u = auth.currentUser;
                  if (u) {
                      await deleteDoc(doc(db, "Users", userID));
                      await deleteUser(u);
                      navigation.navigate("LoginForm");
                  }
              } catch (error) {
                  console.log(error);
                  Alert.alert("Error", "Failed to delete account.");
              }
          }}
      ]);
  };

  const handleLogout = () => { 
    Alert.alert("Logout", "Are you sure?", [{ text: "Cancel", style: "cancel" }, { text: "Logout", style: "destructive", onPress: () => signOut(auth).then(() => navigation.navigate("login")) }]);
  };

  // --- REMINDER LOGIC ---
  const handleSaveReminder = async () => { 
    if (!newReminder.patientId || !newReminder.medicine || !newReminder.dosage || !newReminder.supply || times.some(t => t === '')) {
      Alert.alert("Error", "Please fill in all required fields."); return;
    }
    setIsSaving(true); 
    try {
      let targetUid = null;
      const q = query(collection(db, "Users"), where("customID", "==", newReminder.patientId.trim()));
      const querySnapshot = await getDocs(q);
      if (!querySnapshot.empty) {
        const userDoc = querySnapshot.docs[0];
        if (userDoc.data().role === 'Patient') targetUid = userDoc.id;
      } 
      if (!targetUid) {
        const docRef = doc(db, "Users", newReminder.patientId.trim());
        const docSnap = await getDoc(docRef);
        if (docSnap.exists() && docSnap.data().role === 'Patient') targetUid = docSnap.id;
      }
      if (!targetUid) { Alert.alert("Patient Not Found", "Check Patient ID."); setIsSaving(false); return; }

      const supplyNum = parseInt(newReminder.supply) || 0;
      const today = getTodayDateString();
      let finalDosesTaken = { date: today };
      let finalCurrentSupply = supplyNum;

      if (editingReminderId) {
          const oldDoc = await getDoc(doc(db, "Reminders", editingReminderId));
          if (oldDoc.exists()) {
            const oldData = oldDoc.data();
            finalCurrentSupply = (oldData.initialSupply === supplyNum) ? oldData.currentSupply : supplyNum;
            if (oldData.dosesTakenToday && oldData.dosesTakenToday.date === today) {
              times.forEach(t => {
                  if (oldData.dosesTakenToday[t]) finalDosesTaken[t] = oldData.dosesTakenToday[t];
                  else finalDosesTaken[t] = "Ongoing";
              });
            } else { times.forEach(t => finalDosesTaken[t] = "Ongoing"); }
          }
      } else { times.forEach(t => finalDosesTaken[t] = "Ongoing"); }

      const reminderData = {
        patientId: targetUid, inputPatientId: newReminder.patientId,
        medicine: newReminder.medicine, dosage: newReminder.dosage,
        description: newReminder.description, initialSupply: supplyNum, 
        currentSupply: finalCurrentSupply, times: times.filter(t => t),
        doctorId: userID, dosesTakenToday: finalDosesTaken, 
      };
      
      if (editingReminderId) {
        await updateDoc(doc(db, "Reminders", editingReminderId), reminderData);
        Speech.speak(`Reminder updated for ${newReminder.medicine}`);
        Alert.alert("Success", "Reminder updated!");
      } else {
        await addDoc(collection(db, "Reminders"), { ...reminderData, createdAt: serverTimestamp() });
        Speech.speak(`Reminder set for ${newReminder.medicine}`);
        Alert.alert("Success", "Reminder added!");
      }
      setReminderModalVisible(false); setEditingReminderId(null); setNewReminder({ patientId: '', medicine: '', dosage: '', supply: '', description: '' }); setTimes(['']); fetchData(); 
    } catch (error) { console.log(error); Alert.alert("Error", "Failed to save reminder."); } finally { setIsSaving(false); }
  };

  // --- TIME HANDLERS ---
  const handleTimeChange = (text, index) => { 
    const newTimes = [...times]; newTimes[index] = text; setTimes(newTimes);
  };
  const addTimeSlot = () => setTimes([...times, '']);
  const removeTimeSlot = (index) => { 
    const newTimes = [...times]; newTimes.splice(index, 1); setTimes(newTimes);
  };

  // --- EDIT & DELETE REMINDER HANDLERS ---
  const handleEditPress = () => {
    if (!selectedReminder) return;
    setEditingReminderId(selectedReminder.id);
    setNewReminder({
      patientId: selectedReminder.inputPatientId || selectedReminder.patientId,
      medicine: selectedReminder.medicine, dosage: selectedReminder.dosage,
      supply: (selectedReminder.initialSupply || 0).toString(), description: selectedReminder.description,
    });
    setTimes(selectedReminder.times || ['']);
    setViewModalVisible(false); setReminderModalVisible(true);
  };

  const handleDeletePress = () => {
    if (!selectedReminder) return;
    Alert.alert("Delete", "Are you sure?", [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => {
          try { await deleteDoc(doc(db, "Reminders", selectedReminder.id)); setViewModalVisible(false); fetchData(); } 
          catch (error) { console.log(error); Alert.alert("Error", "Failed to delete"); }
    }}]);
  };

  // --- STATS ---
  const handleOpenStats = async () => {
    setDropdownVisible(false); setStatsModalVisible(true); setIsLoadingStats(true); setChartData(null);
    try {
      const q = query(collection(db, "Reminders"), where("doctorId", "==", userID));
      const querySnapshot = await getDocs(q);
      const countsPerDay = {};
      querySnapshot.forEach(doc => { const timestamp = doc.data().createdAt; if (timestamp) { const date = timestamp.toDate().toISOString().split('T')[0]; countsPerDay[date] = (countsPerDay[date] || 0) + 1; } });
      const sortedDates = Object.keys(countsPerDay).sort().slice(-7);
      const labels = sortedDates.map(d => `${d.split('-')[1]}/${d.split('-')[2]}`);
      const data = sortedDates.map(d => countsPerDay[d]);
      setChartData({ labels: labels.length ? labels : ["Today"], datasets: [{ data: data.length ? data : [0] }] });
    } catch (error) { console.log(error); Alert.alert("Error", "Could not load stats"); }
    setIsLoadingStats(false);
  };

  const chartConfig = { backgroundColor: "#fff", backgroundGradientFrom: "#fff", backgroundGradientTo: "#fff", color: (opacity = 1) => `rgba(74, 144, 226, ${opacity})`, labelColor: (opacity = 1) => `rgba(0,0,0, ${opacity})`, decimalPlaces: 0 };

  if (loadingUser) return (<View style={[styles.container, {justifyContent:'center', alignItems:'center'}]}><ActivityIndicator size="large" color="#4A90E2"/><Text style={{marginTop: 10, color: '#666'}}>Loading Doctor Profile...</Text></View>);
  if (!user) return (<View style={[styles.container, {justifyContent:'center', alignItems:'center'}]}><Text style={{fontSize: 18, color: 'red'}}>Error: User Profile Not Found.</Text></View>);

  return (
    <View style={styles.container}>
      {/* ================= HOME HEADER (Image Click REMOVED) ================= */}
      <View style={styles.homeHeader}>
        <TouchableOpacity onPress={() => setDropdownVisible(!dropdownVisible)} style={styles.profileSection}>
          {/* Tanggalin ang Image Click dito */}
          {user?.profilePic ? <Image source={{ uri: user.profilePic }} style={styles.homeProfilePic} /> : <View style={[styles.homeProfilePic, styles.placeholderProfile]}><Text style={styles.placeholderText}>{user?.fullName ? user.fullName.charAt(0).toUpperCase() : 'D'}</Text></View>}
          <View style={styles.profileTextContainer}><Text style={styles.profileName}>{user?.fullName}</Text><Text style={styles.profileRole}>{user?.role}</Text></View>
        </TouchableOpacity>
        {dropdownVisible && (
          <View style={styles.homeDropdown}>
            <TouchableOpacity onPress={() => { setModalVisible(true); setDropdownVisible(false); }} style={styles.dropdownItem}><Text style={styles.dropdownText}>Profile</Text></TouchableOpacity>
            <TouchableOpacity onPress={handleOpenStats} style={styles.dropdownItem}><Text style={styles.dropdownText}>Statistics</Text></TouchableOpacity>
            <TouchableOpacity onPress={handleLogout} style={styles.dropdownItem}><Text style={styles.dropdownText}>Logout</Text></TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.searchContainer}><Ionicons name="search" size={20} color="#999" /><TextInput style={styles.searchBar} placeholder="Search reminders..." value={searchQuery} onChangeText={setSearchQuery} /></View>

      <FlatList
        data={filteredReminders} keyExtractor={item => item.id}
        renderItem={({ item }) => <ReminderItem item={item} onViewPress={() => { setSelectedReminder(item); setViewModalVisible(true); }} />}
        ListHeaderComponent={<Text style={styles.listTitle}>Active Reminders</Text>}
        ListEmptyComponent={<Text style={styles.emptyListText}>No reminders found.</Text>}
        contentContainerStyle={{ paddingHorizontal: 15, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={['#4A90E2']} />}
      />

      {/* ================= PROFILE MODAL (UPDATED WITH IMAGE CLICK LOGIC) ================= */}
      <Modal visible={modalVisible} animationType="slide">
        <View style={styles.modalHeader}><Text style={styles.modalTitle}>Profile</Text><TouchableOpacity onPress={() => setModalVisible(false)}><Ionicons name="close" size={24} color="#333" /></TouchableOpacity></View>
        <ScrollView style={styles.modalContainer}>
          <View style={styles.profile_personalHeader}>
            {/* Logic: I-click for edit kapag isEditing. I-click for view kapag HINDI isEditing. */}
            <TouchableOpacity 
                onPress={isEditing ? pickImage : handleViewImage} 
                disabled={!isEditing && !editUser.profilePic} // I-disable kung walang pic AT hindi editing mode
            >
              {editUser.profilePic ? <Image source={{ uri: editUser.profilePic }} style={styles.profile_modalProfilePic} /> : <View style={[styles.profile_modalProfilePic, styles.placeholderProfile]}><Text style={styles.placeholderText}>{editUser.fullName ? editUser.fullName.charAt(0).toUpperCase() : 'D'}</Text></View>}
              {isEditing && <Text style={{textAlign:'center', color:'#3498DB', fontSize:12}}>{editUser.profilePic ? 'Change Photo' : 'Add Photo'}</Text>} {/* <-- FIX APPLIED */}
            </TouchableOpacity>
            <View style={{ marginLeft: 15 }}><Text style={styles.profile_modalName}>{user?.fullName}</Text><Text style={styles.profile_DoctorID}>{user?.DoctorID}</Text></View>
          </View>

          {/* Email (Read-only) */}
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Email</Text>
            <Text style={styles.profile_valueText}>{editUser.email}</Text>
          </View>

          {/* Specialization (Editable) */}
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Specialization</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.specialization} onChangeText={t => setEditUser({...editUser, specialization: t})} /> : <Text style={styles.profile_valueText}>{editUser.specialization}</Text>}
          </View>

          {/* License Number (Editable) */}
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>License Number</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.licenseNumber} onChangeText={t => setEditUser({...editUser, licenseNumber: t})} /> : <Text style={styles.profile_valueText}>{editUser.licenseNumber}</Text>}
          </View>

          {/* Sex (Read-only for now) */}
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Sex</Text>
            <Text style={styles.profile_valueText}>{editUser.sex}</Text>
          </View>

          {/* Date of Birth (Read-only and Formatted) */}
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Date of Birth</Text>
            <Text style={styles.profile_valueText}>
              {editUser.dateOfBirth ? new Date(editUser.dateOfBirth).toDateString() : 'N/A'}
            </Text>
          </View>

          {/* --- EXISTING FIELDS --- */}
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Full Name</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.fullName} onChangeText={t => setEditUser({...editUser, fullName: t})} /> : <Text style={styles.profile_valueText}>{editUser.fullName}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Address</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.address} onChangeText={t => setEditUser({...editUser, address: t})} /> : <Text style={styles.profile_valueText}>{editUser.address}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Contact</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.contactNumber} onChangeText={t => setEditUser({...editUser, contactNumber: t})} /> : <Text style={styles.profile_valueText}>{editUser.contactNumber}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Hospital</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.hospital} onChangeText={t => setEditUser({...editUser, hospital: t})} /> : <Text style={styles.profile_valueText}>{editUser.hospital}</Text>}</View>
          
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, marginBottom:20 }}>
            {!isEditing ? (
              <><TouchableOpacity onPress={() => setIsEditing(true)} style={styles.profile_editBtn}><Text style={styles.profile_buttonText}>Edit</Text></TouchableOpacity><TouchableOpacity onPress={() => setModalVisible(false)} style={styles.profile_closeBtn}><Text style={styles.profile_buttonText}>Close</Text></TouchableOpacity></>
            ) : (
              <><TouchableOpacity onPress={handleSaveProfile} style={styles.profile_saveBtn} disabled={isSaving}><Text style={styles.profile_buttonText}>{isSaving ? 'Saving...' : 'Save'}</Text></TouchableOpacity><TouchableOpacity onPress={() => { setIsEditing(false); setEditUser(user); setNewProfilePic(null); }} style={styles.profile_cancelBtn}><Text style={styles.profile_buttonText}>Cancel</Text></TouchableOpacity></>
            )}
          </View>
          {/* DELETE ACCOUNT */}
          <TouchableOpacity onPress={handleDeleteAccount} style={styles.deleteAccountButton}><Ionicons name="trash" size={18} color="red" /><Text style={styles.deleteAccountText}>Delete Account</Text></TouchableOpacity>
          <View style={{height: 40}}/>
        </ScrollView>
      </Modal>
      {/* ================= END PROFILE MODAL ================= */}

      {/* REMINDER MODAL (unchanged) */}
      <Modal visible={reminderModalVisible} animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{flex:1}}>
          <View style={styles.modalHeader}><Text style={styles.modalTitle}>{editingReminderId ? "Edit Reminder" : "Add Reminder"}</Text><TouchableOpacity onPress={() => setReminderModalVisible(false)}><Ionicons name="close" size={24} color="#333" /></TouchableOpacity></View>
          <ScrollView style={styles.modalContainer}>
            <Text style={styles.formLabel}>Patient ID *</Text><TextInput style={styles.formInput} placeholder="User ID" value={newReminder.patientId} onChangeText={v => setNewReminder({...newReminder, patientId: v})} />
            <Text style={styles.formLabel}>Medicine *</Text><TextInput style={styles.formInput} placeholder="Name" value={newReminder.medicine} onChangeText={v => setNewReminder({...newReminder, medicine: v})} />
            <Text style={styles.formLabel}>Dosage *</Text><TextInput style={styles.formInput} placeholder="e.g., 500mg" value={newReminder.dosage} onChangeText={v => setNewReminder({...newReminder, dosage: v})} />
            <Text style={styles.formLabel}>Total Tablets *</Text><TextInput style={styles.formInput} placeholder="e.g., 30" keyboardType="numeric" value={newReminder.supply} onChangeText={v => setNewReminder({...newReminder, supply: v})} />
            <Text style={styles.formLabel}>Description</Text><TextInput style={[styles.formInput, {height:80}]} multiline value={newReminder.description} onChangeText={v => setNewReminder({...newReminder, description: v})} />
            <Text style={styles.formLabel}>Times (HH:MM AM/PM)</Text>
            {/* FIX: Used addTimeSlot & removeTimeSlot here */}
            {times.map((time, i) => (<View key={i} style={{flexDirection:'row', marginBottom:10}}><TextInput style={[styles.formInput, {flex:1}]} placeholder="8:00 AM" value={time} onChangeText={t => handleTimeChange(t, i)} />{i > 0 && <TouchableOpacity onPress={() => removeTimeSlot(i)} style={{justifyContent:'center', padding:5}}><Ionicons name="remove-circle" size={24} color="red"/></TouchableOpacity>}</View>))}
            <TouchableOpacity onPress={addTimeSlot} style={styles.addTimeButton}><Text style={styles.addTimeText}>+ Add Time</Text></TouchableOpacity>
            <View style={{flexDirection:'row', marginTop:30, marginBottom:50}}><TouchableOpacity onPress={handleSaveReminder} style={[styles.button, styles.saveBtn]} disabled={isSaving}><Text style={styles.buttonText}>{isSaving ? "Saving..." : "Save"}</Text></TouchableOpacity><TouchableOpacity onPress={() => setReminderModalVisible(false)} style={[styles.button, styles.cancelBtn]}><Text style={styles.buttonText}>Cancel</Text></TouchableOpacity></View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* VIEW MODAL (unchanged) */}
      <Modal visible={viewModalVisible} animationType="fade" transparent={true}>
        <View style={styles.viewModalOverlay}>
            <View style={styles.viewModalContainer}>
                <ScrollView showsVerticalScrollIndicator={false}>
                    <Text style={styles.viewModalTitle}>{selectedReminder?.patientName}</Text>
                    <Text style={{textAlign:'center', color:'#555', fontSize:14, marginBottom:5}}>ID: {selectedReminder?.patientCustomId}</Text>
                    <Text style={styles.viewModalSubtitle}>{selectedReminder?.medicine}</Text>
                    <View style={styles.viewSupplyContainer}><SupplyCircle current={selectedReminder?.currentSupply || 0} total={selectedReminder?.initialSupply || 0} /><Text style={{marginTop: 5}}>Supply Left</Text></View>
                    <View style={styles.viewDetailRow}><Text style={styles.viewLabel}>Dosage:</Text><Text style={styles.viewValue}>{selectedReminder?.dosage}</Text></View>
                    <View style={styles.viewDetailRow}><Text style={styles.viewLabel}>Description:</Text><Text style={styles.viewValue}>{selectedReminder?.description || 'None'}</Text></View>
                    <Text style={[styles.formLabel, {marginTop: 15}]}>Schedule</Text>
                    {selectedReminder?.times?.map(time => {
                        const today = getTodayDateString();
                        let status = (selectedReminder.dosesTakenToday?.date === today) ? (selectedReminder.dosesTakenToday[time] || 'Pending') : 'Pending';
                        return (<View key={time} style={{flexDirection:'row', justifyContent:'space-between', padding:10, borderBottomWidth:1, borderColor:'#eee'}}><Text>{time}</Text><Text style={{color: status==='Taken'?'green': status==='Missed'?'red':'orange', fontWeight:'bold'}}>{status}</Text></View>)
                    })}
                </ScrollView>
                <View style={{flexDirection:'row', marginTop:20, gap: 10}}>
                    {/* FIX: Connected to handleEditPress and handleDeletePress */}
                    <TouchableOpacity onPress={handleEditPress} style={[styles.button, styles.editBtn]}><Text style={styles.buttonText}>Edit</Text></TouchableOpacity>
                    <TouchableOpacity onPress={handleDeletePress} style={[styles.button, styles.deleteBtn]}><Text style={styles.buttonText}>Delete</Text></TouchableOpacity>
                </View>
                <TouchableOpacity onPress={() => setViewModalVisible(false)} style={styles.closeBtn}><Text style={styles.buttonText}>Close</Text></TouchableOpacity>
            </View>
        </View>
      </Modal>

      {/* STATS MODAL (unchanged) */}
      <Modal visible={statsModalVisible} animationType="slide" transparent={true}>
        <View style={styles.viewModalOverlay}>
            <View style={styles.viewModalContainer}>
                <Text style={styles.viewModalTitle}>Statistics</Text>
                {isLoadingStats ? <ActivityIndicator size="large" color="#4A90E2" style={{marginVertical: 40}}/> : (chartData && <LineChart data={chartData} width={Dimensions.get("window").width - 60} height={220} chartConfig={chartConfig} bezier style={{marginVertical: 20}}/>)}
                <TouchableOpacity onPress={() => setStatsModalVisible(false)} style={styles.closeBtn}><Text style={styles.buttonText}>Close</Text></TouchableOpacity>
            </View>
        </View>
      </Modal>
      
      {/* NEW: Image Viewer Modal (Using editUser.profilePic) */}
      <ImageModal 
          visible={isImageViewerVisible} 
          imageUrl={editUser?.profilePic} 
          onClose={() => setIsImageViewerVisible(false)}
      />

      <TouchableOpacity style={styles.fab} onPress={() => { setEditingReminderId(null); setNewReminder({ patientId: '', medicine: '', dosage: '', supply: '', description: '' }); setTimes(['']); setReminderModalVisible(true); }}>
        <Ionicons name="add" size={30} color="white" />
      </TouchableOpacity>
    </View>
  );
}

const imageModalStyles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.9)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    fullImage: {
        width: Dimensions.get('window').width * 0.9,
        height: Dimensions.get('window').height * 0.7, // Adjust height as needed
    },
    closeButton: {
        position: 'absolute',
        top: Platform.OS === 'ios' ? 50 : 30,
        right: 20,
        zIndex: 100,
        padding: 10,
    }
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F7F9' },
  homeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', paddingHorizontal: 20, paddingVertical: 20, backgroundColor: '#4A90E2', paddingTop: Platform.OS === 'ios' ? 60 : 40, borderBottomLeftRadius:20, borderBottomRightRadius:20, position: 'relative' },
  profileSection: { flexDirection: 'row', alignItems: 'center' },
  homeProfilePic: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: 'white' },
  profileTextContainer: { marginLeft: 12 },
  profileName: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  profileRole: { color: 'white', fontSize: 13, opacity: 0.9 },
  homeDropdown: { position: 'absolute', top: 100, left: 20, backgroundColor: 'white', padding: 10, borderRadius: 10, elevation: 5, zIndex:999, shadowColor: '#000', shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.25, shadowRadius: 3.84, minWidth: 150 },
  dropdownItem: { padding: 12, borderBottomWidth: 1, borderColor: '#f0f0f0' },
  dropdownText: { fontSize: 15, color: '#333' },
  searchContainer: { flexDirection:'row', backgroundColor:'white', margin:15, padding:10, borderRadius:10, alignItems:'center', elevation:2 },
  searchBar: { flex:1, marginLeft:10, fontSize: 15 },
  reminderItemContainer: { backgroundColor:'white', marginHorizontal:15, marginBottom:10, padding:15, borderRadius:10, flexDirection:'row', justifyContent:'space-between', alignItems:'center', elevation:2 },
  reminderInfoContainer: { flex: 1 },
  reminderPatientName: { fontWeight:'bold', fontSize:16 },
  reminderMedicine: { color:'#555', marginTop: 2 },
  reminderDosage: { color:'#777', marginTop: 2 },
  viewButton: { backgroundColor:'#EAF2FD', paddingVertical: 8, paddingHorizontal: 16, borderRadius:15 },
  viewButtonText: { color:'#4A90E2', fontWeight:'bold' },
  listTitle: { fontSize:18, fontWeight:'bold', margin:15 },
  emptyListText: { textAlign:'center', color:'#888', marginTop:20 },
  modalContainer: { flex:1, backgroundColor:'#F4F7F9', padding:20 },
  modalTitle: { fontSize:24, fontWeight:'bold', marginBottom:20, textAlign:'center', marginTop: 10 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 15 },
  formLabel: { fontWeight:'bold', marginTop:15, marginBottom:5, fontSize: 14, color: '#333' },
  formInput: { backgroundColor:'white', padding:12, borderRadius:8, borderWidth:1, borderColor:'#ddd', fontSize: 15 },
  addTimeButton: { alignSelf:'center', marginTop:10, padding: 8 },
  addTimeText: { color:'#4A90E2', fontWeight:'bold', fontSize: 15 },
  button: { padding: 15, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flex: 1, marginHorizontal: 5, minHeight: 50 },
  buttonText: { color: 'white', fontWeight: 'bold', fontSize: 16, textAlign: 'center' },
  saveBtn: { backgroundColor:'#2ECC71' }, cancelBtn: { backgroundColor:'#E74C3C' }, editBtn: { backgroundColor:'#3498DB' }, deleteBtn: { backgroundColor:'#E74C3C' },
  closeBtn: { backgroundColor:'#95A5A6', marginTop: 15, padding: 15, borderRadius: 10, alignItems: 'center', justifyContent: 'center', minHeight: 50, width: '100%' },
  profile_personalHeader: { flexDirection:'row', alignItems:'center', marginBottom:20, backgroundColor: 'white', padding: 15, borderRadius: 10 },
  profile_modalProfilePic: { width:80, height:80, borderRadius:40 },
  profile_modalName: { fontSize:20, fontWeight:'bold' },
  profile_DoctorID: { color:'#666', fontSize: 14, marginTop: 4 },
  profile_detailRow: { marginBottom:15, backgroundColor: 'white', padding: 15, borderRadius: 8 },
  profile_inputLabel: { fontWeight:'bold', color:'#555', marginBottom: 8 },
  profile_input: { backgroundColor:'#f9f9f9', padding:12, borderWidth:1, borderColor:'#ddd', borderRadius:5, fontSize: 15 },
  profile_valueText: { paddingVertical:10, fontSize:16, color: '#333' },
  profile_editBtn: { backgroundColor:'#3498DB', padding:12, borderRadius:8, flex:1, alignItems:'center', marginRight:5 },
  profile_saveBtn: { backgroundColor:'#2ECC71', padding:12, borderRadius:8, flex:1, alignItems:'center', marginRight:5 },
  profile_cancelBtn: { backgroundColor:'#E74C3C', padding:12, borderRadius:8, flex:1, alignItems:'center' },
  profile_closeBtn: { backgroundColor:'#95A5A6', padding:12, borderRadius:8, flex:1, alignItems:'center' },
  profile_buttonText: { color: 'white', fontWeight: 'bold', fontSize: 15 },
  deleteAccountButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 20, padding: 15, borderWidth: 1, borderColor: '#FECACA', borderRadius: 10, backgroundColor: '#FEF2F2' },
  deleteAccountText: { color:'red', fontWeight: 'bold', marginLeft: 8, fontSize: 15 },
  viewModalOverlay: { flex:1, backgroundColor:'rgba(0,0,0,0.5)', justifyContent:'center', alignItems:'center' },
  viewModalContainer: { width:'90%', backgroundColor:'white', borderRadius:20, padding:20, maxHeight:'80%' },
  viewModalTitle: { fontSize:22, fontWeight:'bold', textAlign:'center', color: '#333' },
  viewModalSubtitle: { fontSize:16, textAlign:'center', color:'#666', marginBottom:20, marginTop: 5 },
  viewSupplyContainer: { alignItems:'center', backgroundColor:'#f9f9f9', padding:15, borderRadius:10, marginBottom:15 },
  viewDetailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderColor: '#eee', width: '100%' },
  viewLabel: { fontWeight: 'bold', color: '#555', width: '30%' },
  viewValue: { color: '#333', width: '65%', textAlign: 'right' },
  fab: { position:'absolute', bottom:30, right:30, width:60, height:60, borderRadius:30, backgroundColor:'#4A90E2', justifyContent:'center', alignItems:'center', elevation:8, shadowColor: '#000', shadowOffset: {width: 0, height: 4}, shadowOpacity: 0.3, shadowRadius: 4.65 },
  placeholderProfile: { backgroundColor: '#4A90E2', justifyContent: 'center', alignItems: 'center' },
  placeholderText: { color: 'white', fontSize: 20, fontWeight: 'bold' },
});