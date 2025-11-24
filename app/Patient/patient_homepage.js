import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { deleteUser, signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc, getDoc,
  getDocs, increment,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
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
// --- EXPO ROUTER IMPORTS ---
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';

import { auth, db, storage } from '../../firebaseconfig';
import SupplyCircle from '../Doctor/SupplyCircle';

// Notification Handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false,
  }),
});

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

const getTodayDateString = () => new Date().toISOString().split('T')[0]; 

function PatientReminderItem({ item, onViewPress, onLongPress }) {
  let status = item.status;
  let statusStyle = styles.doseOngoing; 
  if (status === 'Taken') statusStyle = styles.doseTaken;
  else if (status === 'Missed') statusStyle = styles.doseMissed;

  return (
    <TouchableOpacity onPress={onViewPress} onLongPress={onLongPress} style={styles.reminderCard} delayLongPress={500}>
      <View style={styles.reminderIcon}><Ionicons name="medkit" size={24} color="#4A90E2" /></View>
      <View style={styles.reminderInfo}>
        <Text style={styles.reminderMedicine}>{item.medicineName}</Text>
        <Text style={styles.reminderDosage}>{item.dosage}</Text>
        <Text style={styles.reminderDoctor}>{item.isSelf ? "Set by: Me" : (item.doctorName === 'Guardian' ? "Set by: Guardian" : `Dr. ${item.doctorName}`)}</Text> 
      </View>
      <View style={styles.reminderActions}>
        <View style={[styles.doseStatusBadge, statusStyle.container]}><Text style={statusStyle.text}>{item.status}</Text></View>
        <Text style={styles.reminderTimeText}>{item.scheduledTime}</Text>
      </View>
    </TouchableOpacity>
  );
}

export default function UserHome() { // <--- REMOVED PROPS
  // --- EXPO ROUTER HOOKS ---
  const { userID } = useLocalSearchParams();
  const router = useRouter();

  const [user, setUser] = useState(null);
  
  // UI States
  const [modalVisible, setModalVisible] = useState(false);
  const [dropdownVisible, setDropdownVisible] = useState(false);
  const [imageViewVisible, setImageViewVisible] = useState(false);

  // EDIT PROFILE STATES
  const [editUser, setEditUser] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [newProfilePic, setNewProfilePic] = useState(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Reminder & Data States
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [newReminder, setNewReminder] = useState({ medicine: '', dosage: '', supply: '', description: '' });
  const [times, setTimes] = useState(['']);
  const [dosesForToday, setDosesForToday] = useState([]);
  const [takenCount, setTakenCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const [viewModalVisible, setViewModalVisible] = useState(false);
  const [selectedDose, setSelectedDose] = useState(null);
  const [isMarkingAsTaken, setIsMarkingAsTaken] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredDoses, setFilteredDoses] = useState([]);

  // Notifications
  const responseListener = useRef();
  const notificationListener = useRef();

  useEffect(() => {
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('default', { name: 'default', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 250, 250, 250], lightColor: '#FF231F7C' });
    }
    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => { Speech.stop(); Speech.speak(response.notification.request.content.body, { language: 'en-US', rate: 0.9 }); });
    notificationListener.current = Notifications.addNotificationReceivedListener(notification => { Speech.stop(); Speech.speak(notification.request.content.body, { language: 'en-US', rate: 0.9 }); });
    return () => { if (responseListener.current) responseListener.current.remove(); if (notificationListener.current) notificationListener.current.remove(); };
  }, []);

  const scheduleAlarms = useCallback(async (fetchedDoses) => {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return;
    await Notifications.cancelAllScheduledNotificationsAsync();
    const now = new Date();
    fetchedDoses.forEach(async (dose) => {
        if (dose.status !== 'Ongoing' || dose.currentSupply <= 0) return;
        const timeParts = parseTime(dose.scheduledTime);
        if (!timeParts) return;
        const triggerDate = new Date();
        triggerDate.setHours(timeParts.hour, timeParts.minute, 0, 0);
        if (triggerDate <= now) return;
        await Notifications.scheduleNotificationAsync({
            content: { title: "Medication Reminder 💊", body: `Time to take your ${dose.medicineName} (${dose.dosage}).`, sound: 'default', data: { doseId: dose.id }, priority: Notifications.AndroidNotificationPriority.MAX }, trigger: triggerDate, 
        });
    });
  }, []);

  const fetchData = useCallback(async () => {
    if (!userID) return;
    setIsLoading(true);
    const today = getTodayDateString(); 
    try {
      const docRef = doc(db, "Users", userID);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) { const userData = docSnap.data(); setUser(userData); setEditUser(userData); } 
      else { Alert.alert("Error", "User not found"); router.replace("/Accounts/login"); return; } // <--- FIXED NAV
    } catch (e) { console.log("Error fetching user:", e); }

    try {
      const remindersQuery = query(collection(db, "Reminders"), where("patientId", "==", userID));
      const querySnapshot = await getDocs(remindersQuery);
      const batch = writeBatch(db); 
      let todayDoses = []; 
      for (const reminderDoc of querySnapshot.docs) {
        const reminder = reminderDoc.data();
        const reminderId = reminderDoc.id;
        let creatorName = 'Unknown';
        const creatorId = reminder.doctorId;
        if (creatorId === userID) creatorName = "Me"; 
        else if (creatorId) {
          const creatorDoc = await getDoc(doc(db, "Users", creatorId)); 
          if (creatorDoc.exists()) creatorName = creatorDoc.data().role === 'Guardian' ? 'Guardian' : creatorDoc.data().fullName;
        }
        const reminderTimes = Array.isArray(reminder.times) ? reminder.times : [];
        if (!reminder.dosesTakenToday || reminder.dosesTakenToday.date !== today) { const newDosesTaken = { date: today }; reminderTimes.forEach(time => { newDosesTaken[time] = "Ongoing"; }); batch.update(reminderDoc.ref, { dosesTakenToday: newDosesTaken }); reminder.dosesTakenToday = newDosesTaken; }
        reminderTimes.forEach(time => { 
          let status = reminder.dosesTakenToday[time]; 
          if (status === "Ongoing") {
            const timeParts = parseTime(time);
            if (timeParts) {
              const scheduleTime = new Date(); scheduleTime.setHours(timeParts.hour, timeParts.minute, 0, 0);
              const deadlineTime = new Date(scheduleTime.getTime()); deadlineTime.setMinutes(scheduleTime.getMinutes() + 5); 
              if (new Date() > deadlineTime) { status = "Missed"; batch.update(reminderDoc.ref, { [`dosesTakenToday.${time}`]: "Missed" }); }
            }
          }
          todayDoses.push({ id: `${reminderId}_${time}`, reminderId: reminderId, medicineName: reminder.medicine, dosage: reminder.dosage, scheduledTime: time, status: status, doctorName: creatorName, isSelf: creatorId === userID, currentSupply: reminder.currentSupply, initialSupply: reminder.initialSupply, description: reminder.description || 'None' });
        });
      }
      await batch.commit(); 
      setTakenCount(todayDoses.filter(d => d.status === 'Taken').length);
      setMissedCount(todayDoses.filter(d => d.status === 'Missed').length);
      todayDoses.sort((a, b) => {
        const timeA = parseTime(a.scheduledTime); const timeB = parseTime(b.scheduledTime);
        if (!timeA) return 1; if (!timeB) return -1; if (timeA.hour !== timeB.hour) return timeA.hour - timeB.hour; return timeA.minute - timeB.minute;
      });
      setDosesForToday(todayDoses); setFilteredDoses(todayDoses); scheduleAlarms(todayDoses);
    } catch (e) { console.log("Error fetching reminders:", e); }
    setIsLoading(false);
  }, [userID, scheduleAlarms]); // Removed navigation dependency

  useEffect(() => { if(userID) fetchData(); const appStateSubscription = AppState.addEventListener('change', nextAppState => { if (nextAppState === 'active' && userID) fetchData(); }); return () => appStateSubscription.remove(); }, [fetchData, userID]);
  useEffect(() => { if (searchQuery === '') setFilteredDoses(dosesForToday); else { const lower = searchQuery.toLowerCase(); const filtered = dosesForToday.filter(d => d.medicineName.toLowerCase().includes(lower) || d.doctorName.toLowerCase().includes(lower)); setFilteredDoses(filtered); } }, [searchQuery, dosesForToday]);
  const onRefresh = useCallback(async () => { setIsRefreshing(true); await fetchData(); setIsRefreshing(false); }, [fetchData]); 

  // --- IMAGE & PROFILE LOGIC ---

  // 1. Upload Function (XHR)
  const uploadImageToFirebase = async (uri, customID) => {
    if (!uri) return null;
    try {
      const blob = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.onload = function () { resolve(xhr.response); };
        xhr.onerror = function (e) { reject(new TypeError("Network request failed")); };
        xhr.responseType = "blob";
        xhr.open("GET", uri, true);
        xhr.send(null);
      });
      const filename = `profile_${customID}_${Date.now()}.jpg`;
      const storageRef = ref(storage, `profile_pictures/${filename}`);
      await uploadBytes(storageRef, blob);
      blob.close();
      return await getDownloadURL(storageRef);
    } catch (error) { console.log("Upload Error:", error); return null; }
  };

  // 2. Pick Image for EDIT Mode (FIXED)
  const pickImageForEdit = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ 
          mediaTypes: 'images', // <--- FIXED: String literal
          allowsEditing: true, aspect: [1, 1], quality: 0.5 
      });
      if (!result.canceled) {
          setNewProfilePic(result.assets[0].uri);
          setEditUser({ ...editUser, profilePic: result.assets[0].uri });
      }
    } catch { Alert.alert("Error", "Could not pick image."); }
  };

  // 3. Save Profile (For Edit Mode - Handles Uploading)
  const handleSaveProfile = async () => {
    setIsSaving(true);
    try {
      let finalProfilePic = editUser.profilePic;
      
      if (newProfilePic) {
         console.log("Uploading new image from Edit Mode...");
         const downloadURL = await uploadImageToFirebase(newProfilePic, user.customID);
         if (downloadURL) finalProfilePic = downloadURL;
      }

      const updatedData = { ...editUser, profilePic: finalProfilePic };
      await updateDoc(doc(db, "Users", userID), updatedData); 
      
      setUser(updatedData); 
      setEditUser(updatedData); 
      setNewProfilePic(null); 
      setIsEditing(false);
      
      Alert.alert("Success", "Profile updated successfully!");
    } catch (error) { 
        console.log("Save Profile Error:", error);
        Alert.alert("Error", "Failed to update profile. Try again."); 
    } 
    finally { setIsSaving(false); }
  };

  const handleDateChange = (event, selectedDate) => { setShowDatePicker(false); if (selectedDate) setEditUser({ ...editUser, dateOfBirth: selectedDate.toISOString() }); };

  // --- REMINDERS & ACTIONS ---
  const handleSavePatientReminder = async () => {
    if (!newReminder.medicine || !newReminder.dosage || !newReminder.supply || times.some(t => t === '')) { Alert.alert("Error", "Please fill in all required fields."); return; }
    setIsSaving(true);
    try {
        const supplyNum = parseInt(newReminder.supply) || 0; const today = getTodayDateString(); const newDosesTaken = { date: today }; times.filter(t => t).forEach(t => newDosesTaken[t] = "Ongoing");
        await addDoc(collection(db, "Reminders"), { patientId: userID, medicine: newReminder.medicine, dosage: newReminder.dosage, description: newReminder.description, initialSupply: supplyNum, currentSupply: supplyNum, times: times.filter(t => t), doctorId: userID, dosesTakenToday: newDosesTaken, createdAt: serverTimestamp() });
        Speech.speak(`Added ${newReminder.medicine} to your schedule.`); Alert.alert("Success", "Personal reminder added!"); setAddModalVisible(false); setNewReminder({ medicine: '', dosage: '', supply: '', description: '' }); setTimes(['']); fetchData();
    } catch { Alert.alert("Error", "Failed to save."); } finally { setIsSaving(false); }
  };
  const handleTimeChange = (text, idx) => { const newT = [...times]; newT[idx] = text; setTimes(newT); };
  const addTimeSlot = () => setTimes([...times, '']);
  const removeTimeSlot = (index) => { const newTimes = [...times]; newTimes.splice(index, 1); setTimes(newTimes); };
  const handleLongPressReminder = (item) => { Alert.alert("Remove Reminder?", `Delete "${item.medicineName}"?`, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { try { await deleteDoc(doc(db, "Reminders", item.reminderId)); fetchData(); } catch { Alert.alert("Error", "Could not delete."); } } }]); };
  const handleMarkAsTaken = async () => { if (!selectedDose) return; if (selectedDose.currentSupply <= 0) { Alert.alert("Out of Stock", "Supply is already empty."); return; } Speech.stop(); setIsMarkingAsTaken(true); try { const reminderDocRef = doc(db, "Reminders", selectedDose.reminderId); const batch = writeBatch(db); batch.update(reminderDocRef, { [`dosesTakenToday.${selectedDose.scheduledTime}`]: "Taken" }); batch.update(reminderDocRef, { currentSupply: increment(-1) }); await batch.commit(); await fetchData(); setViewModalVisible(false); } catch { Alert.alert("Error", "Failed to update."); } setIsMarkingAsTaken(false); };
  const handleMarkAsMissed = async () => { if (!selectedDose) return; Speech.stop(); try { const reminderDocRef = doc(db, "Reminders", selectedDose.reminderId); await updateDoc(reminderDocRef, { [`dosesTakenToday.${selectedDose.scheduledTime}`]: "Missed" }); await fetchData(); setViewModalVisible(false); } catch { Alert.alert("Error", "Failed to update."); } };
  const handleViewDetails = (item) => { setSelectedDose(item); setViewModalVisible(true); };
  const handleDeleteAccount = () => { Alert.alert("Delete Account", "Permanent?", [{text:"Cancel"}, {text:"Delete", style:"destructive", onPress: async()=>{ try { const u = auth.currentUser; if(u) { await deleteDoc(doc(db,"Users",userID)); await deleteUser(u); router.replace("/Accounts/login"); } } catch { Alert.alert("Error", "Failed to delete account"); } }}]); };
  const handleLogout = () => { Alert.alert("Logout", "Are you sure?", [{text:"Cancel"}, {text:"Logout", onPress:()=>{ signOut(auth).then(() => router.replace("/Accounts/login")); }}]); };

  if (isLoading) return <View style={styles.loader}><ActivityIndicator size="large" color="#4A90E2"/></View>;
  if (!user) return <View style={styles.loader}><Text>User data not found.</Text></View>;

  return (
    <View style={styles.container}>
      {/* HIDE HEADER */}
      <Stack.Screen options={{ headerShown: false }} />

      {/* HEADER */}
      <View style={styles.doctorHeader}>
        <View style={styles.headerContent}>
          <TouchableOpacity onPress={() => setDropdownVisible(!dropdownVisible)} style={styles.profileContainer}>
             {user.profilePic ? <Image source={{ uri: user.profilePic }} style={styles.headerProfilePic} /> : <View style={[styles.headerProfilePic, {backgroundColor:'#ccc', justifyContent:'center', alignItems:'center'}]}><Ionicons name="person" size={30} color="#fff"/></View>}
          </TouchableOpacity>
          <View style={styles.headerTextInfo}><Text style={styles.headerUserName}>{user.fullName}</Text><Text style={styles.headerUserRole}>{user.role}</Text></View>
        </View>
      </View>

      {/* SEARCH & STATS */}
      <View style={styles.searchContainer}><Ionicons name="search" size={20} color="#999" /><TextInput style={styles.searchBar} placeholder="Search reminders..." value={searchQuery} onChangeText={setSearchQuery} placeholderTextColor="#999"/></View>
      <View style={styles.statsContainer}>
        <View style={styles.statCard}><Text style={styles.statNumber}>{dosesForToday.filter(d => d.status === 'Ongoing').length}</Text><Text style={styles.statLabel}>Ongoing</Text></View>
        <View style={styles.statCard}><Text style={[styles.statNumber, styles.statTaken]}>{takenCount}</Text><Text style={styles.statLabel}>Taken</Text></View>
        <View style={styles.statCard}><Text style={[styles.statNumber, styles.statMissed]}>{missedCount}</Text><Text style={styles.statLabel}>Missed</Text></View>
      </View>

      {/* SCHEDULE LIST */}
      <View style={styles.scheduleSection}>
        <Text style={styles.sectionTitle}>Todays Schedule</Text>
        <FlatList
          data={filteredDoses} keyExtractor={(item) => item.id}
          renderItem={({ item }) => (<PatientReminderItem item={item} onViewPress={() => handleViewDetails(item)} onLongPress={() => handleLongPressReminder(item)} />)}
          ListEmptyComponent={<View style={styles.emptyState}><Ionicons name="calendar" size={50} color="#CCCCCC" /><Text style={styles.emptyStateText}>No reminders for today</Text></View>}
          contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={['#4A90E2']} />}
        />
      </View>
      <TouchableOpacity style={styles.fab} onPress={() => setAddModalVisible(true)}><Ionicons name="add" size={30} color="white" /></TouchableOpacity>

      {/* DROPDOWN */}
      {dropdownVisible && (
        <View style={styles.dropdownMenu}>
            <TouchableOpacity onPress={() => { setModalVisible(true); setDropdownVisible(false); }} style={styles.dropdownItem}><Ionicons name="person" size={18} color="#333" /><Text style={styles.dropdownText}>Profile</Text></TouchableOpacity>
            <TouchableOpacity onPress={handleLogout} style={styles.dropdownItem}><Ionicons name="log-out" size={18} color="#333" /><Text style={styles.dropdownText}>Logout</Text></TouchableOpacity>
        </View>
      )}

      {/* ADD REMINDER MODAL */}
      <Modal visible={addModalVisible} animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{flex:1}}>
          <View style={styles.modalHeader}><Text style={styles.modalTitle}>Add Personal Reminder</Text><TouchableOpacity onPress={() => setAddModalVisible(false)}><Ionicons name="close" size={24} color="#333" /></TouchableOpacity></View>
          <ScrollView style={styles.modalContainer}>
            <Text style={styles.formLabel}>Medicine Name</Text><TextInput style={styles.formInput} value={newReminder.medicine} onChangeText={t => setNewReminder({...newReminder, medicine: t})} placeholder="e.g. Vitamin C" />
            <Text style={styles.formLabel}>Dosage</Text><TextInput style={styles.formInput} value={newReminder.dosage} onChangeText={t => setNewReminder({...newReminder, dosage: t})} placeholder="e.g. 1 Tablet" />
            <Text style={styles.formLabel}>Total Supply</Text><TextInput style={styles.formInput} value={newReminder.supply} onChangeText={t => setNewReminder({...newReminder, supply: t})} placeholder="e.g. 30" keyboardType="numeric" />
            <Text style={styles.formLabel}>Notes</Text><TextInput style={styles.formInput} value={newReminder.description} onChangeText={t => setNewReminder({...newReminder, description: t})} placeholder="Optional notes" />
            <Text style={styles.formLabel}>Times</Text>
            {times.map((time, i) => (<View key={i} style={styles.timeSlotContainer}><TextInput style={styles.timeInput} value={time} onChangeText={t => handleTimeChange(t, i)} placeholder="8:00 AM" />{i > 0 && <TouchableOpacity onPress={() => removeTimeSlot(i)} style={styles.removeTimeButton}><Ionicons name="remove-circle" size={24} color="red"/></TouchableOpacity>}</View>))}
            <TouchableOpacity onPress={addTimeSlot} style={styles.addTimeButton}><Ionicons name="add-circle" size={20} color="#4A90E2" /><Text style={styles.addTimeText}>Add Time</Text></TouchableOpacity>
            <View style={styles.modalActions}><TouchableOpacity onPress={handleSavePatientReminder} style={[styles.btn, styles.saveBtn]} disabled={isSaving}><Text style={styles.btnTxt}>{isSaving ? "Saving..." : "Save Reminder"}</Text></TouchableOpacity><TouchableOpacity onPress={() => setAddModalVisible(false)} style={[styles.btn, styles.cancelBtn]}><Text style={styles.btnTxt}>Cancel</Text></TouchableOpacity></View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* ================================================== */}
      {/* MAIN PROFILE MODAL */}
      {/* ================================================== */}
      <Modal visible={modalVisible} animationType="slide">
        <View style={styles.modalHeader}><Text style={styles.modalTitle}>Profile</Text><TouchableOpacity onPress={() => setModalVisible(false)}><Ionicons name="close" size={24} color="#333" /></TouchableOpacity></View>
        <ScrollView style={styles.modalContainer}>
          
          {/* LOGIC FOR PROFILE PIC CLICK */}
          <View style={styles.profileHeader}>
            <TouchableOpacity 
                onPress={
                    isEditing 
                    ? pickImageForEdit // EDIT MODE: Choose Photo
                    : (user.profilePic ? () => setImageViewVisible(true) : null) // NORMAL MODE: View if exists, Do nothing if null
                }
                disabled={!isEditing && !user.profilePic} // Disable if no pic in normal mode
            >
                {/* Image Display */}
                {(isEditing ? editUser.profilePic : user.profilePic) ? (
                    <Image source={{ uri: isEditing ? editUser.profilePic : user.profilePic }} style={styles.profileImage} />
                ) : (
                    <View style={[styles.profileImage, {backgroundColor:'#ccc', justifyContent:'center', alignItems:'center'}]}><Ionicons name="person" size={40} color="#fff"/></View>
                )}

                {/* Edit Mode Label (Add or Change) */}
                {isEditing && (
                    <>
                      <View style={styles.editIconBadge}><Ionicons name="camera" size={16} color="white" /></View>
                      <Text style={{textAlign:'center', color:'#4A90E2', fontSize:12, marginTop: 5}}>
                        {editUser.profilePic ? "Change Photo" : "Add Photo"}
                      </Text>
                    </>
                )}
            </TouchableOpacity>
            <View style={styles.profileInfo}><Text style={styles.profileName}>{user.fullName}</Text><Text style={styles.profileID}>ID: {user.customID || user.PatientID || "N/A"}</Text></View>
          </View>
          
          <View style={styles.inputGroup}><Text style={styles.label}>Name</Text>{isEditing ? <TextInput style={styles.input} value={editUser.fullName} onChangeText={t=>setEditUser({...editUser, fullName:t})}/> : <Text style={styles.value}>{editUser.fullName}</Text>}</View>
          <View style={styles.inputGroup}><Text style={styles.label}>Email</Text><Text style={[styles.value, {color: '#999'}]}>{editUser.email}</Text></View>
          <View style={styles.inputGroup}><Text style={styles.label}>Contact</Text>{isEditing ? <TextInput style={styles.input} value={editUser.contactNumber} onChangeText={t=>setEditUser({...editUser, contactNumber:t})}/> : <Text style={styles.value}>{editUser.contactNumber}</Text>}</View>
          <View style={styles.inputGroup}><Text style={styles.label}>Address</Text>{isEditing ? <TextInput style={styles.input} value={editUser.address} onChangeText={t=>setEditUser({...editUser, address:t})}/> : <Text style={styles.value}>{editUser.address || 'N/A'}</Text>}</View>
          <View style={styles.inputGroup}><Text style={styles.label}>Condition</Text>{isEditing ? <TextInput style={styles.input} value={editUser.medical_condition} onChangeText={t=>setEditUser({...editUser, medical_condition:t})}/> : <Text style={styles.value}>{editUser.medical_condition || 'N/A'}</Text>}</View>
          
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Sex</Text>
            {isEditing ? (
               <View style={{flexDirection: 'row', gap: 10}}><TouchableOpacity onPress={()=>setEditUser({...editUser, sex: 'Male'})} style={{padding: 5, backgroundColor: editUser.sex === 'Male' ? '#4A90E2' : '#ddd', borderRadius: 4}}><Text style={{color: editUser.sex === 'Male'?'white':'black'}}>Male</Text></TouchableOpacity><TouchableOpacity onPress={()=>setEditUser({...editUser, sex: 'Female'})} style={{padding: 5, backgroundColor: editUser.sex === 'Female' ? '#E91E63' : '#ddd', borderRadius: 4}}><Text style={{color: editUser.sex === 'Female'?'white':'black'}}>Female</Text></TouchableOpacity></View>
            ) : (<Text style={styles.value}>{editUser.sex || 'N/A'}</Text>)}
          </View>

           <View style={styles.inputGroup}>
            <Text style={styles.label}>Birthday</Text>
            {isEditing ? (
              <TouchableOpacity onPress={() => setShowDatePicker(true)} style={{flex:1, paddingVertical:5}}><Text style={{fontSize:16}}>{editUser.dateOfBirth ? new Date(editUser.dateOfBirth).toDateString() : "Select Date"}</Text></TouchableOpacity>
            ) : (<Text style={styles.value}>{editUser.dateOfBirth ? new Date(editUser.dateOfBirth).toDateString() : 'N/A'}</Text>)}{showDatePicker && (<DateTimePicker value={editUser.dateOfBirth ? new Date(editUser.dateOfBirth) : new Date()} mode="date" display="default" onChange={handleDateChange}/>)}
          </View>
          
          <View style={styles.profileActions}>
             {!isEditing ? (
               <><TouchableOpacity onPress={()=>setIsEditing(true)} style={[styles.btn, styles.editBtn]}><Text style={styles.btnTxt}>Edit Profile</Text></TouchableOpacity><TouchableOpacity onPress={()=>setModalVisible(false)} style={[styles.btn, styles.closeBtn]}><Text style={styles.btnTxt}>Close</Text></TouchableOpacity></>
             ) : (
               <><TouchableOpacity onPress={handleSaveProfile} style={[styles.btn, styles.saveBtn]}><Text style={styles.btnTxt}>{isSaving ? "Saving..." : "Save Changes"}</Text></TouchableOpacity><TouchableOpacity onPress={()=>{setIsEditing(false); setEditUser(user); setNewProfilePic(null);}} style={[styles.btn, styles.cancelBtn]}><Text style={styles.btnTxt}>Cancel</Text></TouchableOpacity></>
             )}
          </View>
          <TouchableOpacity onPress={handleDeleteAccount} style={styles.deleteAccountButton}><Ionicons name="trash" size={18} color="red" /><Text style={styles.deleteAccountText}>Delete Account</Text></TouchableOpacity>
          <View style={{height: 50}}/> 
        </ScrollView>
      </Modal>

      {/* FULL SCREEN IMAGE */}
      <Modal visible={imageViewVisible} transparent={true} animationType="fade">
        <View style={styles.fullImageOverlay}>
            <TouchableOpacity onPress={() => setImageViewVisible(false)} style={styles.fullImageClose}><Ionicons name="close" size={30} color="white" /></TouchableOpacity>
            {user.profilePic && <Image source={{ uri: user.profilePic }} style={styles.fullImage} resizeMode="contain" />}
        </View>
      </Modal>

      {/* VIEW DOSE MODAL */}
      <Modal visible={viewModalVisible} animationType="slide" transparent={true}>
        <View style={styles.overlay}>
          <View style={styles.popup}>
            {selectedDose && (
                <>
                  <Text style={styles.popupTitle}>{selectedDose.medicineName}</Text><Text style={styles.popupSubtitle}>Source: {selectedDose.isSelf ? "Me" : (selectedDose.doctorName === 'Guardian' ? 'Guardian' : `Dr. ${selectedDose.doctorName}`)}</Text>
                  <View style={styles.supplyContainer}><SupplyCircle current={selectedDose.currentSupply} total={selectedDose.initialSupply} /><Text style={styles.supplyText}>Remaining Supply</Text></View>
                  <View style={styles.doseDetails}><Text style={styles.detailText}>Dosage: {selectedDose.dosage}</Text><Text style={styles.detailText}>Time: {selectedDose.scheduledTime}</Text><Text style={styles.detailText}>Notes: {selectedDose.description}</Text></View>
                  {selectedDose.status === 'Ongoing' && (<View style={styles.doseActions}><TouchableOpacity onPress={handleMarkAsMissed} style={[styles.btn, styles.cancelBtn]} disabled={isMarkingAsTaken}><Text style={styles.btnTxt}>Skip</Text></TouchableOpacity><TouchableOpacity onPress={handleMarkAsTaken} style={[styles.btn, styles.saveBtn, isMarkingAsTaken && {opacity: 0.7}]} disabled={isMarkingAsTaken}><Text style={styles.btnTxt}>{isMarkingAsTaken ? "Saving..." : "Take"}</Text></TouchableOpacity></View>)}
                </>
            )}
            <View style={{alignItems: 'center', marginTop: 15}}><TouchableOpacity onPress={()=>setViewModalVisible(false)} style={styles.circularCloseBtn}><Ionicons name="close" size={28} color="#666" /></TouchableOpacity></View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  doctorHeader: { backgroundColor: '#4A90E2', paddingTop: 60, paddingBottom: 35, paddingHorizontal: 20, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, zIndex: 1, position: 'relative' },
  headerContent: { flexDirection: 'row', alignItems: 'center' },
  profileContainer: { position: 'relative', marginRight: 15 },
  headerProfilePic: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: 'rgba(255,255,255,0.5)' },
  headerTextInfo: { flex: 1 },
  headerUserName: { fontSize: 20, fontWeight: 'bold', color: '#FFFFFF' },
  headerUserRole: { fontSize: 14, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  dropdownMenu: { position: 'absolute', top: 115, left: 20, backgroundColor: 'white', borderRadius: 12, padding: 8, elevation: 20, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 10, minWidth: 140, zIndex: 9999 },
  dropdownItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12 },
  dropdownText: { marginLeft: 8, fontSize: 14, color: '#374151' },
  searchContainer: { flexDirection: 'row', backgroundColor: 'white', marginHorizontal: 20, marginTop: -25, marginBottom: 15, padding: 12, borderRadius: 12, alignItems: 'center', elevation: 5, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 4, zIndex: 2 },
  searchBar: { marginLeft: 10, flex: 1, fontSize: 16, color: '#333', paddingVertical: 4 },
  statsContainer: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 20, marginTop: 5 },
  statCard: { backgroundColor: 'white', padding: 15, borderRadius: 12, alignItems: 'center', flex: 1, marginHorizontal: 5, elevation: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 3 },
  statNumber: { fontSize: 24, fontWeight: 'bold', color: '#4A90E2', marginBottom: 4 },
  statTaken: { color: '#10B981' },
  statMissed: { color: '#EF4444' },
  statLabel: { fontSize: 12, color: '#6B7280', fontWeight: '500' },
  scheduleSection: { flex: 1, paddingHorizontal: 20 },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: '#1F2937', marginBottom: 15 },
  listContent: { paddingBottom: 100 },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
  emptyStateText: { marginTop: 12, fontSize: 16, color: '#9CA3AF', textAlign: 'center' },
  reminderCard: { backgroundColor: 'white', padding: 16, marginBottom: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', elevation: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 3 },
  reminderIcon: { marginRight: 12 },
  reminderInfo: { flex: 1 },
  reminderMedicine: { fontSize: 16, fontWeight: 'bold', color: '#1F2937', marginBottom: 2 },
  reminderDosage: { color: '#6B7280', fontSize: 14, marginBottom: 4 },
  reminderDoctor: { color: '#4A90E2', fontSize: 12, fontWeight: '500' },
  reminderActions: { alignItems: 'flex-end' },
  reminderTimeText: { fontWeight: 'bold', marginTop: 4, color: '#374151' },
  doseStatusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  doseOngoing: { container: {backgroundColor:'#EFF6FF'}, text:{color:'#4A90E2', fontSize:12, fontWeight:'bold'} },
  doseTaken: { container: {backgroundColor:'#ECFDF5'}, text:{color:'#10B981', fontSize:12, fontWeight:'bold'} },
  doseMissed: { container: {backgroundColor:'#FEF2F2'}, text:{color:'#EF4444', fontSize:12, fontWeight:'bold'} },
  fab: { position: 'absolute', bottom: 30, right: 30, width: 60, height: 60, borderRadius: 30, backgroundColor: '#4A90E2', justifyContent: 'center', alignItems: 'center', elevation: 5, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 15, paddingTop: 60, backgroundColor: 'white', borderBottomWidth: 1, borderBottomColor: '#E5E7EB' },
  modalContainer: { flex: 1, padding: 20, backgroundColor: '#F8FAFC' },
  modalTitle: { fontSize: 20, fontWeight: 'bold', color: '#1F2937' },
  formLabel: { fontWeight: '600', marginTop: 15, marginBottom: 8, fontSize: 14, color: '#374151' },
  formInput: { backgroundColor: 'white', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB', fontSize: 16 },
  timeSlotContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  timeInput: { flex: 1, backgroundColor: 'white', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D1D5DB', fontSize: 16 },
  removeTimeButton: { justifyContent:'center', padding: 5, marginLeft: 8 },
  addTimeButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', marginTop: 10, padding: 10 },
  addTimeText: { color: '#4A90E2', fontWeight: '600', fontSize: 15, marginLeft: 6 },
  modalActions: { flexDirection:'row', marginTop:30, marginBottom: 50 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', padding: 20, borderRadius: 12, marginBottom: 20 },
  profileImage: { width: 80, height: 80, borderRadius: 40, borderWidth: 3, borderColor: '#4A90E2', position: 'relative' },
  editIconBadge: { position: 'absolute', bottom: 0, right: 0, backgroundColor: '#4A90E2', width: 24, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'white' },
  profileInfo: { marginLeft: 15, flex: 1 },
  profileName: { fontSize: 20, fontWeight: 'bold', color: '#1F2937' },
  profileID: { color:'#4A90E2', fontWeight:'bold', marginTop: 5, fontSize: 14 },
  inputGroup: { backgroundColor: 'white', padding: 16, borderRadius: 8, marginBottom: 12, flexDirection: 'row', alignItems: 'center' },
  label: { fontWeight: '600', width: 80, color: '#374151' },
  input: { flex: 1, borderBottomWidth: 1, borderColor: '#D1D5DB', fontSize: 16, paddingVertical: 4 },
  value: { flex: 1, color: '#374151', fontSize: 16 },
  profileActions: { flexDirection:'row', marginTop:20 },
  deleteAccountButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 30, padding: 12, borderWidth: 1, borderColor: '#FECACA', borderRadius: 8, backgroundColor: '#FEF2F2' },
  deleteAccountText: { color:'red', fontWeight: '600', marginLeft: 8 },
  fullImageOverlay: { flex: 1, backgroundColor: 'black', justifyContent: 'center', alignItems: 'center' },
  fullImage: { width: '100%', height: '80%' },
  fullImageClose: { position: 'absolute', top: 50, right: 20, padding: 10, zIndex: 10 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  popup: { width: '100%', backgroundColor: 'white', borderRadius: 16, padding: 24 },
  popupTitle: { fontSize: 22, fontWeight: 'bold', textAlign: 'center', color: '#1F2937', marginBottom: 4 },
  popupSubtitle: { textAlign:'center', color:'#6B7280', fontSize: 14, marginBottom: 20 },
  supplyContainer: { alignItems:'center', marginVertical:20 },
  supplyText: { marginTop: 8, fontSize: 14, color: '#6B7280' },
  doseDetails: { marginBottom: 20 },
  detailText: { fontSize: 16, color: '#374151', marginBottom: 8 },
  doseActions: { flexDirection:'row', marginTop:20, justifyContent:'space-between' },
  btn: { flex: 1, padding: 14, borderRadius: 8, alignItems: 'center', marginHorizontal: 5 },
  btnTxt: { color: 'white', fontWeight: '600', fontSize: 14 },
  editBtn: { backgroundColor: '#4A90E2' },
  saveBtn: { backgroundColor: '#10B981' },
  cancelBtn: { backgroundColor: '#EF4444' },
  closeBtn: { backgroundColor: '#95A5A6', marginTop: 10 },
  circularCloseBtn: { backgroundColor: '#eee', width: 50, height: 50, borderRadius: 25, justifyContent: 'center', alignItems: 'center' },
});