import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { deleteUser, signOut } from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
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

export default function GuardianHome() { // <--- REMOVED PROPS
  // --- EXPO ROUTER HOOKS ---
  const { userID } = useLocalSearchParams();
  const router = useRouter();
  
  // --- STATES ---
  const [user, setUser] = useState(null);
  const [editUser, setEditUser] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [newProfilePic, setNewProfilePic] = useState(null);
  const [showDatePicker, setShowDatePicker] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [dropdownVisible, setDropdownVisible] = useState(false);
  const [imageViewVisible, setImageViewVisible] = useState(false);
  
  const [loadingUser, setLoadingUser] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Reminder & Data States
  const [reminders, setReminders] = useState([]);
  const [filteredReminders, setFilteredReminders] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  
  // Modals
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [linkModalVisible, setLinkModalVisible] = useState(false);
  const [viewModalVisible, setViewModalVisible] = useState(false);
  
  const [selectedReminder, setSelectedReminder] = useState(null);
  const [editingReminderId, setEditingReminderId] = useState(null);
  
  const [newReminder, setNewReminder] = useState({ patientId: '', medicine: '', dosage: '', supply: '', description: '' });
  const [times, setTimes] = useState(['']);
  const [linkPatientId, setLinkPatientId] = useState('');
  const [isLinking, setIsLinking] = useState(false);

  // --- FETCH DATA ---
  const fetchData = useCallback(async () => {
    if (!userID) return; // Safety Check

    try {
      setLoadingUser(true);

      // 1. GUARDIAN PROFILE
      const docRef = doc(db, "Users", userID);
      const docSnap = await getDoc(docRef);
      
      let currentLinkedIds = [];

      if (docSnap.exists()) {
        const userData = docSnap.data();
        setUser(userData);
        setEditUser(userData);
        currentLinkedIds = userData.linkedPatientIds || [];
      } else {
        Alert.alert("Error", "User not found");
        router.replace("/Accounts/login");
        return;
      }

      // 2. REMINDERS (Only for linked patients)
      if (currentLinkedIds.length > 0) {
        const q = query(collection(db, "Reminders"), where("patientId", "in", currentLinkedIds));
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

            // Fetch Patient Info
            try {
                const pDoc = await getDoc(doc(db, "Users", reminderData.patientId));
                if (pDoc.exists()) {
                    patientName = pDoc.data().fullName;
                    patientCustomId = pDoc.data().customID || pDoc.data().PatientID || 'N/A';
                }
            } catch (e) { console.log(e); }

            // Auto-mark Missed Logic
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
                            
                            // 5 MINUTES BUFFER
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

        setReminders(combinedReminders);
        setFilteredReminders(combinedReminders);

      } else {
        setReminders([]);
        setFilteredReminders([]);
      }
      
    } catch (error) { console.error("Fetch Error:", error); } 
    finally { setLoadingUser(false); }
  }, [userID]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Search Filter
  useEffect(() => {
    if (searchQuery === '') setFilteredReminders(reminders);
    else {
      const lower = searchQuery.toLowerCase();
      const filtered = reminders.filter(r => 
        r.patientName?.toLowerCase().includes(lower) || 
        r.medicine?.toLowerCase().includes(lower)
      );
      setFilteredReminders(filtered);
    }
  }, [searchQuery, reminders]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await fetchData();
    setIsRefreshing(false);
  }, [fetchData]);

  // --- IMAGE & PROFILE ---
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
      const filename = `guardian_${customID}_${Date.now()}.jpg`;
      const storageRef = ref(storage, `profile_pictures/${filename}`);
      await uploadBytes(storageRef, blob);
      blob.close();
      return await getDownloadURL(storageRef);
    } catch (error) { console.log("Upload Error:", error); return null; }
  };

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

  const handleSaveProfile = async () => {
    setIsSaving(true);
    try {
      let finalProfilePic = editUser.profilePic;
      if (newProfilePic) {
         const downloadURL = await uploadImageToFirebase(newProfilePic, user.GuardianID);
         if (downloadURL) finalProfilePic = downloadURL;
      }
      const updatedData = { ...editUser, profilePic: finalProfilePic };
      await updateDoc(doc(db, "Users", userID), updatedData); 
      setUser(updatedData); setEditUser(updatedData); setNewProfilePic(null); setIsEditing(false);
      Alert.alert("Success", "Profile updated!");
    } catch { Alert.alert("Error", "Failed to update profile."); } 
    finally { setIsSaving(false); }
  };

  const handleDateChange = (event, selectedDate) => { setShowDatePicker(false); if (selectedDate) setEditUser({ ...editUser, dateOfBirth: selectedDate.toISOString() }); };
  const handleLogout = () => { Alert.alert("Logout", "Are you sure?", [{ text: "Cancel", style: "cancel" }, { text: "Logout", style: "destructive", onPress: () => signOut(auth).then(() => router.replace("/Accounts/login")) }]); }; // <--- FIXED

  const handleDeleteAccount = () => {
      Alert.alert("Delete Account", "Permanent?", [{text:"Cancel"}, {text:"Delete", style:"destructive", onPress: async()=>{ try { const u = auth.currentUser; if(u) { await deleteDoc(doc(db,"Users",userID)); await deleteUser(u); router.replace("/Accounts/login"); } } catch { Alert.alert("Error", "Failed to delete account"); } }}]); // <--- FIXED
  };

  // --- LINK PATIENT ---
  const handleLinkPatient = async () => {
    if (!linkPatientId) { Alert.alert("Error", "Enter Patient ID"); return; }
    setIsLinking(true);
    try {
      let targetUid = null;
      const cleanInput = linkPatientId.trim();
      // Search by Custom ID
      const q = query(collection(db, "Users"), where("customID", "==", cleanInput));
      const querySnapshot = await getDocs(q);
      
      if (!querySnapshot.empty) targetUid = querySnapshot.docs[0].id;
      else {
          // Fallback: Check if input is the actual UID
          const docSnap = await getDoc(doc(db, "Users", cleanInput));
          if(docSnap.exists()) targetUid = docSnap.id;
      }

      if (!targetUid) { Alert.alert("Not Found", "Patient ID not found."); setIsLinking(false); return; }

      const patientRef = doc(db, "Users", targetUid);
      const patientSnap = await getDoc(patientRef);
      
      if (patientSnap.data().role !== 'Patient') { Alert.alert("Invalid", "Not a patient ID."); setIsLinking(false); return; }

      // Update Patient's Guardian ID
      await updateDoc(patientRef, { guardianId: userID });
      
      // Update Guardian's Linked List
      await updateDoc(doc(db, "Users", userID), { linkedPatientIds: arrayUnion(targetUid) });

      Alert.alert("Success", `Linked to ${patientSnap.data().fullName}!`);
      setLinkModalVisible(false); setLinkPatientId(''); fetchData();
    } catch (error) { console.log(error); Alert.alert("Error", "Linking failed."); } 
    finally { setIsLinking(false); }
  };

  // --- REMINDERS ---
  const handleSaveReminder = async () => { 
    if (!newReminder.patientId || !newReminder.medicine || !newReminder.dosage || !newReminder.supply || times.some(t => t === '')) { Alert.alert("Error", "Please fill fields."); return; }
    setIsSaving(true); 
    try {
      // Find Patient UID similar to Link logic
      let targetUid = null;
      const cleanInput = newReminder.patientId.trim();
      const q = query(collection(db, "Users"), where("customID", "==", cleanInput));
      const qs = await getDocs(q);
      if (!qs.empty) targetUid = qs.docs[0].id;
      else { const ds = await getDoc(doc(db, "Users", cleanInput)); if(ds.exists()) targetUid = ds.id; }

      if (!targetUid) { Alert.alert("Error", "Patient not found."); setIsSaving(false); return; }
      
      // Auto-link just in case
      await updateDoc(doc(db, "Users", targetUid), { guardianId: userID });
      await updateDoc(doc(db, "Users", userID), { linkedPatientIds: arrayUnion(targetUid) });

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
        medicine: newReminder.medicine, dosage: newReminder.dosage, description: newReminder.description,
        initialSupply: supplyNum, currentSupply: finalCurrentSupply, times: times.filter(t => t),
        doctorId: userID, dosesTakenToday: finalDosesTaken, 
      };
      
      if (editingReminderId) {
        await updateDoc(doc(db, "Reminders", editingReminderId), reminderData);
        Speech.speak(`Updated ${newReminder.medicine}`);
        Alert.alert("Success", "Updated!");
      } else {
        await addDoc(collection(db, "Reminders"), { ...reminderData, createdAt: serverTimestamp() });
        Speech.speak(`Set ${newReminder.medicine}`);
        Alert.alert("Success", "Added!");
      }
      setAddModalVisible(false); setEditingReminderId(null); setNewReminder({ patientId: '', medicine: '', dosage: '', supply: '', description: '' }); setTimes(['']); fetchData(); 
    } catch (error) { console.log(error); Alert.alert("Error", "Failed to save."); } finally { setIsSaving(false); }
  };

  // --- FIXED HANDLERS (Wiring up the buttons) ---
  const handleTimeChange = (text, idx) => { 
      const newT = [...times]; newT[idx] = text; setTimes(newT); 
  };
  const addTimeSlot = () => setTimes([...times, '']);
  const removeTimeSlot = (index) => { 
      const newTimes = [...times]; newTimes.splice(index, 1); setTimes(newTimes); 
  };
  
  const handleEditPress = () => {
    if (!selectedReminder) return;
    setEditingReminderId(selectedReminder.id);
    setNewReminder({
      patientId: selectedReminder.patientCustomId || selectedReminder.patientId,
      medicine: selectedReminder.medicine, dosage: selectedReminder.dosage,
      supply: (selectedReminder.initialSupply || 0).toString(), description: selectedReminder.description,
    });
    setTimes(selectedReminder.times || ['']);
    setViewModalVisible(false); setAddModalVisible(true);
  };

  const handleDeletePress = () => {
    if (!selectedReminder) return;
    Alert.alert("Action", "Choose action", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete Reminder", style: "destructive", onPress: async () => {
            if (selectedReminder.doctorId === userID) {
                await deleteDoc(doc(db, "Reminders", selectedReminder.id));
                setViewModalVisible(false); fetchData();
            } else { Alert.alert("Permission Denied", "Only the creator can delete this."); }
        }},
        { text: "Unlink Patient", onPress: async () => {
            await updateDoc(doc(db, "Users", userID), { linkedPatientIds: arrayRemove(selectedReminder.patientId) });
            setViewModalVisible(false); fetchData();
        }}
    ]);
  };

  if (loadingUser) return (<View style={styles.container}><ActivityIndicator size="large" color="#4A90E2"/></View>);
  if (!user) return (<View style={styles.container}><Text>Error: User Not Found</Text></View>);

  return (
    <View style={styles.container}>
      {/* HIDE HEADER TO PREVENT CRASH */}
      <Stack.Screen options={{ headerShown: false }} />

      {/* HEADER */}
      <View style={styles.homeHeader}>
        <TouchableOpacity onPress={() => setDropdownVisible(!dropdownVisible)} style={styles.profileSection}>
          {user?.profilePic ? <Image source={{ uri: user.profilePic }} style={styles.homeProfilePic} /> : <View style={[styles.homeProfilePic, styles.placeholderProfile]}><Text style={styles.placeholderText}>{user?.fullName ? user.fullName.charAt(0).toUpperCase() : 'G'}</Text></View>}
          <View style={styles.profileTextContainer}><Text style={styles.profileName}>{user?.fullName}</Text><Text style={styles.profileRole}>{user?.role}</Text></View>
        </TouchableOpacity>
        {dropdownVisible && (
          <View style={styles.homeDropdown}>
            <TouchableOpacity onPress={() => { setModalVisible(true); setDropdownVisible(false); }} style={styles.dropdownItem}><Text style={styles.dropdownText}>Profile</Text></TouchableOpacity>
            <TouchableOpacity onPress={handleLogout} style={styles.dropdownItem}><Text style={styles.dropdownText}>Logout</Text></TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.searchContainer}><Ionicons name="search" size={20} color="#999" /><TextInput style={styles.searchBar} placeholder="Search reminders..." value={searchQuery} onChangeText={setSearchQuery} /></View>

      <FlatList
        data={filteredReminders}
        keyExtractor={item => item.id}
        renderItem={({ item }) => <ReminderItem item={item} onViewPress={() => { setSelectedReminder(item); setViewModalVisible(true); }} />}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={['#4A90E2']} />}
        ListHeaderComponent={<View style={{flexDirection:'row', justifyContent:'space-between', alignItems:'center', marginBottom:10}}><Text style={styles.listTitle}>Reminders</Text><TouchableOpacity onPress={() => {setLinkModalVisible(true); setLinkPatientId('');}} style={{marginRight:15}}><Text style={{color:'#4A90E2', fontWeight:'bold'}}>+ Link Patient</Text></TouchableOpacity></View>}
        ListEmptyComponent={<Text style={styles.emptyListText}>No reminders. Link a patient to see their schedule.</Text>}
        contentContainerStyle={{ paddingHorizontal: 15, paddingBottom: 100 }}
      />

      {/* --- MODALS --- */}

      {/* LINK PATIENT MODAL */}
      <Modal visible={linkModalVisible} transparent animationType="fade">
        <View style={styles.viewModalOverlay}>
            <View style={styles.linkModalContainer}>
                <Text style={styles.modalTitle}>Link Patient</Text>
                <TextInput style={styles.formInput} placeholder="Enter Patient Custom ID (e.g. PAT-XXXX)" value={linkPatientId} onChangeText={setLinkPatientId} autoCapitalize="none"/>
                <View style={styles.modalBtnRow}>
                    <TouchableOpacity onPress={handleLinkPatient} style={[styles.button, styles.saveBtn]} disabled={isLinking}><Text style={styles.buttonText}>{isLinking ? "Linking..." : "Link"}</Text></TouchableOpacity>
                    <TouchableOpacity onPress={() => setLinkModalVisible(false)} style={[styles.button, styles.cancelBtn]}><Text style={styles.buttonText}>Cancel</Text></TouchableOpacity>
                </View>
            </View>
        </View>
      </Modal>

      {/* PROFILE MODAL */}
      <Modal visible={modalVisible} animationType="slide">
        <View style={styles.modalHeader}><Text style={styles.modalTitle}>Profile</Text><TouchableOpacity onPress={() => setModalVisible(false)}><Ionicons name="close" size={24} color="#333" /></TouchableOpacity></View>
        <ScrollView style={styles.modalContainer}>
          <View style={styles.profile_personalHeader}>
            
            {/* Logic: Edit = Picker, Normal = View (or null if no pic) */}
            <TouchableOpacity 
                onPress={isEditing ? pickImageForEdit : (user.profilePic ? () => setImageViewVisible(true) : null)} 
                disabled={!isEditing && !user.profilePic}
            >
              {(isEditing ? editUser.profilePic : user.profilePic) ? 
                <Image source={{ uri: isEditing ? editUser.profilePic : user.profilePic }} style={styles.profile_modalProfilePic} /> 
                : 
                <View style={[styles.profile_modalProfilePic, styles.placeholderProfile]}><Text style={styles.placeholderText}>{editUser.fullName ? editUser.fullName.charAt(0).toUpperCase() : 'G'}</Text></View>
              }

              {/* Show "Change/Add Photo" text ONLY when Editing */}
              {isEditing && (
                  <>
                    <View style={styles.editIconBadge}><Ionicons name="camera" size={16} color="white" /></View>
                    <Text style={{textAlign:'center', color:'#4A90E2', fontSize:12, marginTop: 5}}>{editUser.profilePic ? "Change Photo" : "Add Photo"}</Text>
                  </>
              )}
            </TouchableOpacity>

            <View style={{ marginLeft: 15 }}><Text style={styles.profile_modalName}>{user?.fullName}</Text><Text style={styles.profile_DoctorID}>{user?.GuardianID}</Text></View>
          </View>

          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Full Name</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.fullName} onChangeText={t => setEditUser({...editUser, fullName: t})} /> : <Text style={styles.profile_valueText}>{user?.fullName}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Email</Text><Text style={[styles.profile_valueText, {color:'#888'}]}>{user?.email}</Text></View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Contact</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.contactNumber} onChangeText={t => setEditUser({...editUser, contactNumber: t})} /> : <Text style={styles.profile_valueText}>{user?.contactNumber}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Address</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.address} onChangeText={t => setEditUser({...editUser, address: t})} /> : <Text style={styles.profile_valueText}>{user?.address}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Relation to Patient</Text>{isEditing ? <TextInput style={styles.profile_input} value={editUser.relationship_to_patient} onChangeText={t => setEditUser({...editUser, relationship_to_patient: t})} /> : <Text style={styles.profile_valueText}>{user?.relationship_to_patient}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Sex</Text>{isEditing ? (<View style={{flexDirection: 'row', gap: 10}}><TouchableOpacity onPress={()=>setEditUser({...editUser, sex: 'Male'})} style={{padding: 8, backgroundColor: editUser.sex === 'Male' ? '#4A90E2' : '#eee', borderRadius: 5}}><Text>Male</Text></TouchableOpacity><TouchableOpacity onPress={()=>setEditUser({...editUser, sex: 'Female'})} style={{padding: 8, backgroundColor: editUser.sex === 'Female' ? '#E91E63' : '#eee', borderRadius: 5}}><Text>Female</Text></TouchableOpacity></View>) : <Text style={styles.profile_valueText}>{user?.sex}</Text>}</View>
          <View style={styles.profile_detailRow}><Text style={styles.profile_inputLabel}>Birthday</Text>{isEditing ? <TouchableOpacity onPress={() => setShowDatePicker(true)} style={styles.profile_input}><Text>{editUser.dateOfBirth ? new Date(editUser.dateOfBirth).toDateString() : "Select Date"}</Text></TouchableOpacity> : <Text style={styles.profile_valueText}>{user?.dateOfBirth ? new Date(user.dateOfBirth).toDateString() : 'N/A'}</Text>}{showDatePicker && (<DateTimePicker value={editUser.dateOfBirth ? new Date(editUser.dateOfBirth) : new Date()} mode="date" display="default" onChange={handleDateChange} />)}</View>
          
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, marginBottom:20 }}>
            {!isEditing ? (
              <><TouchableOpacity onPress={() => setIsEditing(true)} style={styles.profile_editBtn}><Text style={styles.profile_buttonText}>Edit Profile</Text></TouchableOpacity><TouchableOpacity onPress={() => setModalVisible(false)} style={styles.profile_closeBtn}><Text style={styles.profile_buttonText}>Close</Text></TouchableOpacity></>
            ) : (
              <><TouchableOpacity onPress={handleSaveProfile} style={styles.profile_saveBtn} disabled={isSaving}><Text style={styles.profile_buttonText}>{isSaving ? 'Saving...' : 'Save Changes'}</Text></TouchableOpacity><TouchableOpacity onPress={() => { setIsEditing(false); setEditUser(user); setNewProfilePic(null); }} style={styles.profile_cancelBtn}><Text style={styles.profile_buttonText}>Cancel</Text></TouchableOpacity></>
            )}
          </View>
          <TouchableOpacity onPress={handleDeleteAccount} style={styles.deleteAccountButton}><Ionicons name="trash" size={18} color="red" /><Text style={styles.deleteAccountText}>Delete Account</Text></TouchableOpacity>
          <View style={{height: 40}}/>
        </ScrollView>
      </Modal>
      
      {/* IMAGE VIEWER */}
      <Modal visible={imageViewVisible} transparent={true} animationType="fade">
        <View style={styles.fullImageOverlay}>
            <TouchableOpacity onPress={() => setImageViewVisible(false)} style={styles.fullImageClose}><Ionicons name="close" size={30} color="white" /></TouchableOpacity>
            {user?.profilePic && <Image source={{ uri: user.profilePic }} style={styles.fullImage} resizeMode="contain" />}
        </View>
      </Modal>

      {/* REMINDER MODAL */}
      <Modal visible={addModalVisible} animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{flex:1}}>
          <ScrollView style={styles.modalContainer}>
            <Text style={styles.modalTitle}>{editingReminderId ? "Edit Reminder" : "Add Reminder"}</Text>
            <Text style={styles.formLabel}>Patient ID *</Text><TextInput style={styles.formInput} placeholder="User ID" value={newReminder.patientId} onChangeText={v => setNewReminder({...newReminder, patientId: v})} />
            <Text style={styles.formLabel}>Medicine *</Text><TextInput style={styles.formInput} placeholder="Name" value={newReminder.medicine} onChangeText={v => setNewReminder({...newReminder, medicine: v})} />
            <Text style={styles.formLabel}>Dosage *</Text><TextInput style={styles.formInput} placeholder="e.g., 500mg" value={newReminder.dosage} onChangeText={v => setNewReminder({...newReminder, dosage: v})} />
            <Text style={styles.formLabel}>Total Tablets *</Text><TextInput style={styles.formInput} placeholder="e.g., 30" keyboardType="numeric" value={newReminder.supply} onChangeText={v => setNewReminder({...newReminder, supply: v})} />
            <Text style={styles.formLabel}>Description</Text><TextInput style={[styles.formInput, {height:80}]} multiline value={newReminder.description} onChangeText={v => setNewReminder({...newReminder, description: v})} />
            <Text style={styles.formLabel}>Times (HH:MM AM/PM)</Text>
            {/* FIX: Wired up handleTimeChange and removeTimeSlot */}
            {times.map((time, i) => (<View key={i} style={{flexDirection:'row', marginBottom:10}}><TextInput style={[styles.formInput, {flex:1}]} placeholder="8:00 AM" value={time} onChangeText={t => handleTimeChange(t, i)} />{i > 0 && <TouchableOpacity onPress={() => removeTimeSlot(i)} style={{justifyContent:'center', padding:5}}><Ionicons name="remove-circle" size={24} color="red"/></TouchableOpacity>}</View>))}
            {/* FIX: Wired up addTimeSlot */}
            <TouchableOpacity onPress={addTimeSlot} style={styles.addTimeButton}><Text style={styles.addTimeText}>+ Add Time</Text></TouchableOpacity>
            <View style={{flexDirection:'row', marginTop:30, marginBottom:50}}><TouchableOpacity onPress={handleSaveReminder} style={[styles.button, styles.saveBtn]} disabled={isSaving}><Text style={styles.buttonText}>{isSaving ? "Saving..." : "Save"}</Text></TouchableOpacity><TouchableOpacity onPress={() => setAddModalVisible(false)} style={[styles.button, styles.cancelBtn]}><Text style={styles.buttonText}>Cancel</Text></TouchableOpacity></View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* VIEW REMINDER MODAL */}
      <Modal visible={viewModalVisible} animationType="fade" transparent={true}>
        <View style={styles.viewModalOverlay}>
            <View style={styles.viewModalContainer}>
                <ScrollView>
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
                    <TouchableOpacity onPress={handleEditPress} style={[styles.button, styles.editBtn]}><Text style={styles.buttonText}>Edit</Text></TouchableOpacity>
                    <TouchableOpacity onPress={handleDeletePress} style={[styles.button, styles.deleteBtn]}><Text style={styles.buttonText}>Delete/Unlink</Text></TouchableOpacity>
                </View>
                <TouchableOpacity onPress={() => setViewModalVisible(false)} style={styles.closeBtn}><Text style={styles.buttonText}>Close</Text></TouchableOpacity>
            </View>
        </View>
      </Modal>

      <TouchableOpacity style={styles.fab} onPress={() => { setEditingReminderId(null); setNewReminder({ patientId: '', medicine: '', dosage: '', supply: '', description: '' }); setTimes(['']); setAddModalVisible(true); }}>
        <Ionicons name="add" size={30} color="white" />
      </TouchableOpacity>
    </View>
  );
}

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
  fullImageOverlay: { flex: 1, backgroundColor: 'black', justifyContent: 'center', alignItems: 'center' },
  fullImage: { width: '100%', height: '80%' },
  fullImageClose: { position: 'absolute', top: 50, right: 20, padding: 10, zIndex: 10 },
  linkModalContainer: { width: '80%', backgroundColor: 'white', borderRadius: 15, padding: 20 },
  modalBtnRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20 },
  editIconBadge: { position: 'absolute', bottom: 0, right: 0, backgroundColor: '#4A90E2', width: 24, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'white' },
});