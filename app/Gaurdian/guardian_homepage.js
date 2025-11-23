import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import * as Speech from 'expo-speech';
import { addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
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
// Siguraduhin tama ang path ng firebaseConfig mo
import { db, storage } from '../../firebaseconfig';
// Kung wala kang SupplyCircle component, tanggalin muna ito o gumawa ng dummy
import SupplyCircle from '../Doctor/SupplyCircle';

// ====================================================================
// = HELPER FUNCTIONS =
// ====================================================================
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
  } catch { 
    // FIX: Inalis ang (error) dito
    return null; 
  }
}

// ====================================================================
// = COMPONENT: ReminderItem =
// ====================================================================
function ReminderItem({ item, onViewPress }) { 
  const [patientName, setPatientName] = useState('Loading...');
  
  useEffect(() => {
    if (item.patientName) {
        setPatientName(item.patientName);
        return;
    }
    const fetchPatientName = async () => {
      if (!item.patientId) { setPatientName('Unknown Patient'); return; }
      try {
        const patientDoc = await getDoc(doc(db, "Users", item.patientId));
        if (patientDoc.exists()) {
          setPatientName(patientDoc.data().fullName);
        } else {
          setPatientName('Patient not found');
        }
      } catch { 
         // FIX: Inalis ang (error) dito
         setPatientName('Error'); 
      }
    };
    fetchPatientName();
  }, [item.patientId, item.patientName]);

  return (
    <View style={styles.reminderItemContainer}>
      <View style={styles.reminderInfoContainer}>
        <Text style={styles.reminderPatientName}>{patientName}</Text>
        <Text style={styles.reminderMedicine}>{item.medicine}</Text>
      </View>
      <TouchableOpacity onPress={onViewPress} style={styles.viewButton}>
        <Text style={styles.viewButtonText}>View</Text>
      </TouchableOpacity>
    </View>
  );
}

// ====================================================================
// = MAIN SCREEN: GuardianHome =
// ====================================================================
export default function GuardianHome({ route, navigation }) {
  const { userID } = route.params;
  const [user, setUser] = useState(null);
  
  // UI States
  const [modalVisible, setModalVisible] = useState(false);
  const [dropdownVisible, setDropdownVisible] = useState(false);
  const [fabMenuVisible, setFabMenuVisible] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  // Data States
  const [reminders, setReminders] = useState([]);
  const [myPatients, setMyPatients] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');

  // Profile Edit States
  const [editUser, setEditUser] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [newProfilePic, setNewProfilePic] = useState(null); 

  // Reminder/Action States
  const [viewModalVisible, setViewModalVisible] = useState(false);
  const [selectedReminder, setSelectedReminder] = useState(null);
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [linkModalVisible, setLinkModalVisible] = useState(false);
  const [patientModalVisible, setPatientModalVisible] = useState(false);
  
  // Form Inputs
  const [linkPatientId, setLinkPatientId] = useState('');
  const [isLinking, setIsLinking] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingReminderId, setEditingReminderId] = useState(null);
  
  const [newReminder, setNewReminder] = useState({
    patientId: '', medicine: '', dosage: '', supply: '', description: '',
  });
  const [times, setTimes] = useState(['']);

  // --- 1. FETCH DATA (User + Reminders) ---
  const fetchData = useCallback(async () => {
    try {
      const docRef = doc(db, "Users", userID);
      const docSnap = await getDoc(docRef);
      
      let currentLinkedIds = [];

      if (docSnap.exists()) {
        const guardianData = docSnap.data();
        setUser(guardianData);
        setEditUser(guardianData);
        currentLinkedIds = guardianData.linkedPatientIds || [];
      } else { 
        Alert.alert("Error", "Guardian account not found"); 
        return;
      }

      if (currentLinkedIds.length > 0) {
        const q = query(collection(db, "Reminders"), where("patientId", "in", currentLinkedIds));
        const querySnapshot = await getDocs(q);
        
        const patientNameCache = new Map();
        const reminderList = [];

        for (const remDoc of querySnapshot.docs) {
            const data = remDoc.data();
            let pName = 'Patient';

            if (patientNameCache.has(data.patientId)) {
                pName = patientNameCache.get(data.patientId);
            } else {
                try {
                    const pDoc = await getDoc(doc(db, "Users", data.patientId));
                    if(pDoc.exists()) {
                        pName = pDoc.data().fullName;
                        patientNameCache.set(data.patientId, pName);
                    }
                } catch {
                    // FIX: Inalis ang (e) dito
                    pName = "Error";
                }
            }
            
            reminderList.push({
                id: remDoc.id,
                ...data,
                patientName: pName
            });
        }
        
        setReminders(reminderList);
        const pList = Array.from(patientNameCache, ([id, name]) => ({ id, name }));
        setMyPatients(pList);

      } else {
        setReminders([]);
        setMyPatients([]);
      }

    } catch (error) {
      // Ito okay lang kasi ginagamit natin sa console
      console.error("Fetch Error:", error);
    }
  }, [userID]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await fetchData();
    setIsRefreshing(false);
  };

  // --- Image Picker ---
  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
      });
      if (!result.canceled) {
        setNewProfilePic(result.assets[0].uri);
        setEditUser({ ...editUser, profilePic: result.assets[0].uri });
      }
    } catch { 
      // FIX: Inalis ang (error) dito
      Alert.alert("Error", "Could not pick image"); 
    }
  };

  const uploadImageToFirebase = async (uri) => {
    try {
      const response = await fetch(uri);
      const blob = await response.blob();
      const filename = `guardian_profiles/${userID}_${Date.now()}.jpg`;
      const storageRef = ref(storage, filename);
      await uploadBytes(storageRef, blob);
      return await getDownloadURL(storageRef);
    } catch {
      // FIX: Inalis ang (error) dito
      return null;
    }
  };

  // --- 2. LINK PATIENT LOGIC ---
  const handleLinkPatient = async () => {
    if (!linkPatientId) {
      Alert.alert("Error", "Please enter a Patient ID.");
      return;
    }
    setIsLinking(true);
    
    try {
      let targetUid = null;
      const cleanInput = linkPatientId.trim();

      const q = query(collection(db, "Users"), where("customID", "==", cleanInput));
      const querySnapshot = await getDocs(q);

      if (!querySnapshot.empty) {
        targetUid = querySnapshot.docs[0].id;
      } else {
        const docRef = doc(db, "Users", cleanInput);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
            targetUid = docSnap.id;
        }
      }

      if (!targetUid) {
        Alert.alert("Not Found", `No patient found with ID: ${cleanInput}`);
        setIsLinking(false);
        return;
      }

      const patientDocRef = doc(db, "Users", targetUid);
      const patientDocSnap = await getDoc(patientDocRef);
      
      if (patientDocSnap.data().role !== 'Patient') {
        Alert.alert("Invalid", "The ID entered exists but is NOT a Patient.");
        setIsLinking(false);
        return;
      }

      await updateDoc(patientDocRef, { guardianId: userID });
      
      const guardianDocRef = doc(db, "Users", userID);
      await updateDoc(guardianDocRef, {
          linkedPatientIds: arrayUnion(targetUid)
      });
      
      Alert.alert("Success", `Successfully linked to ${patientDocSnap.data().fullName}!`);
      setLinkModalVisible(false);
      setLinkPatientId('');
      fetchData();

    } catch (error) {
      console.error("Link Error:", error);
      Alert.alert("Error", "Failed to link patient.");
    } finally {
      setIsLinking(false);
    }
  };

  // --- 3. SAVE REMINDER LOGIC ---
// --- 3. SAVE REMINDER LOGIC (UPDATED WITH TTS ON EDIT) ---
  const handleSaveReminder = async () => {
    if (!newReminder.patientId || !newReminder.medicine || !newReminder.supply || times.some(t => t === '')) {
        Alert.alert("Error", "Please fill in all required fields.");
        return;
    }
    setIsSaving(true);

    try {
        // 1. Hanapin ang Patient UID
        let targetUid = newReminder.patientId;

        // Logic para hanapin ang UID base sa input (Custom ID or Direct UID)
        if (myPatients.some(p => p.id === newReminder.patientId)) {
            targetUid = newReminder.patientId;
        } else {
            const cleanInput = newReminder.patientId.trim();
            const q = query(collection(db, "Users"), where("customID", "==", cleanInput));
            const querySnapshot = await getDocs(q);

            if (!querySnapshot.empty) {
                targetUid = querySnapshot.docs[0].id;
            } else {
                const docSnap = await getDoc(doc(db, "Users", cleanInput));
                if (docSnap.exists()) {
                    targetUid = docSnap.id;
                } else {
                    Alert.alert("Error", "Patient ID not found. Please check the ID.");
                    setIsSaving(false);
                    return;
                }
            }
        }

        // 2. Auto-link logic
        const patientRef = doc(db, "Users", targetUid);
        await updateDoc(patientRef, { guardianId: userID });
        await updateDoc(doc(db, "Users", userID), {
             linkedPatientIds: arrayUnion(targetUid)
        });

        // 3. Prepare Data
        const supplyNum = parseInt(newReminder.supply) || 0;
        const today = getTodayDateString();
        const newDosesTaken = { date: today };
        times.filter(t => t).forEach(t => newDosesTaken[t] = "Ongoing");

        const dataToSave = {
            patientId: targetUid, 
            medicine: newReminder.medicine,
            dosage: newReminder.dosage,
            description: newReminder.description,
            initialSupply: supplyNum,
            currentSupply: supplyNum,
            times: times.filter(t => t),
            doctorId: userID,
            dosesTakenToday: newDosesTaken,
        };

        if (editingReminderId) {
            // --- EDIT MODE ---
            await updateDoc(doc(db, "Reminders", editingReminderId), dataToSave);
            
            // FIX: Idinagdag ang Speech dito
            Speech.speak(`Reminder updated for ${newReminder.medicine}`); 
            
            Alert.alert("Updated", "Reminder updated successfully.");
        } else {
            // --- ADD MODE ---
            await addDoc(collection(db, "Reminders"), {
                ...dataToSave,
                createdAt: serverTimestamp()
            });
            
            // Meron na nito dati dito
            Speech.speak(`Reminder set for ${newReminder.medicine}`); 
            
            Alert.alert("Saved", "New reminder added.");
        }
        
        setAddModalVisible(false);
        setEditingReminderId(null);
        setNewReminder({ patientId: '', medicine: '', dosage: '', supply: '', description: '' });
        setTimes(['']);
        fetchData();

    } catch (error) {
        console.error("Save Reminder Error:", error);
        Alert.alert("Error", "Failed to save reminder.");
    } finally {
        setIsSaving(false);
    }
  };

  // --- 4. DELETE REMINDER LOGIC ---
  const handleDeletePress = () => {
      if (!selectedReminder) return;
      
      if (selectedReminder.doctorId === userID) {
          Alert.alert("Delete", "Permanently delete this reminder?", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: async () => {
                  try {
                      await deleteDoc(doc(db, "Reminders", selectedReminder.id));
                      setViewModalVisible(false);
                      fetchData();
                  } catch (error) {
                      console.log("Delete error:", error);
                  }
              }}
          ]);
      } else {
          Alert.alert("Unlink", "This removes the patient from your view.", [
              { text: "Cancel", style: "cancel" },
              { text: "Unlink", style: "destructive", onPress: async () => {
                  try {
                    await updateDoc(doc(db, "Users", userID), {
                        linkedPatientIds: arrayRemove(selectedReminder.patientId)
                    });
                    setViewModalVisible(false);
                    fetchData();
                  } catch (error) {
                      console.log("Unlink error:", error);
                  }
              }}
          ]);
      }
  };
  
  // --- 5. PROFILE SAVE LOGIC (Updated with Image Upload) ---
  const handleSaveProfile = async () => {
    setIsSaving(true);
    try {
      let updatedData = { ...editUser };
      delete updatedData.dateOfBirth;

      if (newProfilePic) {
        const downloadURL = await uploadImageToFirebase(newProfilePic);
        if (downloadURL) updatedData.profilePic = downloadURL;
      }

      const docRef = doc(db, "Users", userID);
      await updateDoc(docRef, updatedData); 

      setUser(updatedData);
      setNewProfilePic(null);
      setIsEditing(false);
      Alert.alert("Success", "Profile updated successfully!");
    } catch (error) { 
      console.error("Profile Save Error:", error); 
      Alert.alert("Error", "Failed to update profile"); 
    } finally {
        setIsSaving(false);
    }
  };

  // --- Other Handlers ---
  const handleLogout = () => navigation.navigate("LoginForm"); 
  const handleReminderChange = (name, val) => setNewReminder(prev => ({ ...prev, [name]: val }));
  const handleTimeChange = (text, idx) => {
      const newT = [...times]; newT[idx] = text; setTimes(newT);
  };

  const filteredReminders = reminders.filter(r => 
    (r.patientName?.toLowerCase().includes(searchQuery.toLowerCase())) ||
    (r.medicine?.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  if (!user) return <View style={styles.centerLoader}><ActivityIndicator size="large" color="#4A90E2"/></View>;

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.homeHeader}>
        <TouchableOpacity onPress={() => setDropdownVisible(!dropdownVisible)} style={styles.profileSection}>
          {user?.profilePic ? (
            <Image source={{ uri: user.profilePic }} style={styles.homeProfilePic} />
          ) : (
            <View style={[styles.homeProfilePic, styles.placeholderProfile]}>
              <Text style={styles.placeholderText}>
                {user?.fullName ? user.fullName.charAt(0).toUpperCase() : 'G'}
              </Text>
            </View>
          )}
          <View style={styles.profileTextContainer}>
            <Text style={styles.profileName}>{user.fullName}</Text>
            <Text style={styles.profileRole}>{user.role}</Text>
          </View>
        </TouchableOpacity>
        
        {dropdownVisible && (
         <View style={styles.homeDropdown}>
            <TouchableOpacity onPress={() => { setModalVisible(true); setDropdownVisible(false); }} style={styles.dropdownItem}>
                <Text style={styles.dropdownText}>Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleLogout} style={styles.dropdownItem}>
                <Text style={styles.dropdownText}>Logout</Text>
            </TouchableOpacity>
         </View>
      )}
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
         <Ionicons name="search" size={20} color="#999" />
         <TextInput 
            style={styles.searchBar} 
            placeholder="Search patient or medicine..." 
            value={searchQuery}
            onChangeText={setSearchQuery}
         />
      </View>

      {/* List */}
      <FlatList
        data={filteredReminders}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
            <ReminderItem item={item} onViewPress={() => { setSelectedReminder(item); setViewModalVisible(true); }} />
        )}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={['#4A90E2']} />}
        ListEmptyComponent={<Text style={styles.emptyListText}>No reminders. Link a patient or add a reminder.</Text>}
        contentContainerStyle={{ padding: 15, paddingBottom: 100 }}
      />

      {/* FAB & Menu */}
      {fabMenuVisible && (
        <View style={styles.fabDropdown}>
            <TouchableOpacity style={styles.fabDropdownItem} onPress={() => {
                setEditingReminderId(null);
                setNewReminder({ patientId: '', medicine: '', dosage: '', supply: '', description: '' });
                setTimes(['']);
                setAddModalVisible(true);
                setFabMenuVisible(false);
            }}>
                <Ionicons name="add-circle" size={24} color="#4A90E2" />
                <Text style={styles.fabDropdownText}>Add Reminder</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.fabDropdownItem} onPress={() => {
                setLinkModalVisible(true);
                setLinkPatientId('');
                setFabMenuVisible(false);
            }}>
                <Ionicons name="link" size={24} color="#3498DB" />
                <Text style={styles.fabDropdownText}>Link Patient</Text>
            </TouchableOpacity>
        </View>
      )}
      <TouchableOpacity style={styles.fab} onPress={() => setFabMenuVisible(!fabMenuVisible)}>
         <Ionicons name={fabMenuVisible ? "close" : "add"} size={30} color="white" />
      </TouchableOpacity>

      {/* --- MODALS (ADD/EDIT, VIEW, LINK, PROFILE) --- */}
      
      {/* 1. LINK PATIENT MODAL */}
      <Modal visible={linkModalVisible} transparent animationType="fade" onRequestClose={() => setLinkModalVisible(false)}>
         <View style={styles.viewModalOverlay}>
            <View style={styles.linkModalContainer}>
                <Text style={styles.modalTitle}>Link Patient</Text>
                <TextInput 
                    style={styles.formInput} 
                    placeholder="Enter Patient Custom ID (e.g. PAT-GHS645)" 
                    value={linkPatientId}
                    onChangeText={setLinkPatientId}
                    autoCapitalize="none"
                />
                <View style={styles.modalBtnRow}>
                    <TouchableOpacity 
                        onPress={handleLinkPatient} 
                        style={[styles.button, styles.saveBtn, isLinking && { opacity: 0.7 }]}
                        disabled={isLinking}
                    >
                        <Text style={styles.buttonText}>{isLinking ? "Linking..." : "Link"}</Text>
                    </TouchableOpacity>
                    
                    <TouchableOpacity 
                        onPress={() => setLinkModalVisible(false)} 
                        style={[styles.button, styles.cancelBtn]}
                        disabled={isLinking}
                    >
                        <Text style={styles.buttonText}>Cancel</Text>
                    </TouchableOpacity>
                </View>
            </View>
         </View>
      </Modal>

      {/* 2. ADD/EDIT REMINDER MODAL */}
      <Modal visible={addModalVisible} animationType="slide">
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>
        <ScrollView style={styles.modalContainer}>
            <Text style={styles.modalTitle}>{editingReminderId ? "Edit Reminder" : "Add Reminder"}</Text>
            
            <Text style={styles.formLabel}>Patient ID</Text>
            <TouchableOpacity 
                style={styles.patientSelectButton}
                onPress={() => setPatientModalVisible(true)}
                disabled={!!editingReminderId}
            >
                <Text>{newReminder.patientId ? (myPatients.find(p => p.id === newReminder.patientId)?.name || newReminder.patientId) : "Select Patient..."}</Text>
            </TouchableOpacity>
            
            {!editingReminderId && (
                <TextInput 
                    style={[styles.formInput, {marginTop: 10}]} 
                    placeholder="Or enter Custom ID manually (e.g. PAT-GHS645)" 
                    value={newReminder.patientId}
                    onChangeText={(t) => handleReminderChange('patientId', t)}
                    autoCapitalize="none"
                />
            )}

            <Text style={styles.formLabel}>Medicine</Text>
            <TextInput style={styles.formInput} value={newReminder.medicine} onChangeText={t => handleReminderChange('medicine', t)} placeholder="Name of medicine" />
            
            <Text style={styles.formLabel}>Dosage</Text>
            <TextInput style={styles.formInput} value={newReminder.dosage} onChangeText={t => handleReminderChange('dosage', t)} placeholder="e.g. 1 pill" />

            <Text style={styles.formLabel}>Total Supply</Text>
            <TextInput style={styles.formInput} value={newReminder.supply?.toString()} onChangeText={t => handleReminderChange('supply', t)} keyboardType="numeric" placeholder="e.g. 30" />

            <Text style={styles.formLabel}>Times</Text>
            {times.map((time, i) => (
                <View key={i} style={styles.timeSlotContainer}>
                    <TextInput style={styles.timeInput} value={time} onChangeText={t => handleTimeChange(t, i)} placeholder="8:00 AM" />
                    {i > 0 && <TouchableOpacity onPress={() => { const n = [...times]; n.splice(i, 1); setTimes(n); }}><Ionicons name="remove-circle" size={24} color="red"/></TouchableOpacity>}
                </View>
            ))}
            <TouchableOpacity onPress={() => setTimes([...times, ''])} style={styles.addTimeButton}><Text>+ Add Time</Text></TouchableOpacity>

            <View style={styles.modalBtnRow}>
                <TouchableOpacity onPress={handleSaveReminder} style={[styles.button, styles.saveBtn]} disabled={isSaving}>
                    <Text style={styles.buttonText}>{isSaving ? "Saving..." : "Save"}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setAddModalVisible(false)} style={[styles.button, styles.cancelBtn]}>
                    <Text style={styles.buttonText}>Cancel</Text>
                </TouchableOpacity>
            </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* 3. PATIENT LIST MODAL */}
      <Modal visible={patientModalVisible} transparent animationType="slide">
         <View style={styles.viewModalOverlay}>
            <View style={[styles.viewModalContainer, { height: '50%' }]}>
                <Text style={styles.viewModalTitle}>Select Patient</Text>
                <FlatList 
                    data={myPatients}
                    keyExtractor={item => item.id}
                    renderItem={({ item }) => (
                        <TouchableOpacity style={styles.patientListItem} onPress={() => {
                            handleReminderChange('patientId', item.id);
                            setPatientModalVisible(false);
                        }}>
                            <Text style={styles.patientListName}>{item.name}</Text>
                            <Text style={{fontSize:12}}>{item.id}</Text>
                        </TouchableOpacity>
                    )}
                />
                <TouchableOpacity onPress={() => setPatientModalVisible(false)} style={[styles.button, styles.closeBtn]}><Text style={styles.buttonText}>Close</Text></TouchableOpacity>
            </View>
         </View>
      </Modal>

      {/* 4. VIEW DETAILS MODAL */}
      <Modal visible={viewModalVisible} transparent animationType="slide">
        <View style={styles.viewModalOverlay}>
            <View style={styles.viewModalContainer}>
                {selectedReminder && (
                    <ScrollView>
                        <Text style={styles.viewModalTitle}>{selectedReminder.medicine}</Text>
                        <Text style={{textAlign:'center', marginBottom:10}}>{selectedReminder.patientName}</Text>
                        
                        <View style={{alignItems:'center', marginVertical:10}}>
                            <SupplyCircle current={selectedReminder.currentSupply} total={selectedReminder.initialSupply} />
                        </View>

                        <View style={styles.viewDetailRow}>
                            <Text style={styles.viewLabel}>Dosage:</Text>
                            <Text style={styles.viewValue}>{selectedReminder.dosage}</Text>
                        </View>
                        
                        <View style={styles.viewDetailRow}>
                            <Text style={styles.viewLabel}>Description:</Text>
                            <Text style={styles.viewValue}>{selectedReminder.description || 'None'}</Text>
                        </View>

                        <Text style={[styles.formLabel, {marginTop: 15}]}>Todays Schedule</Text>
                        {selectedReminder?.times?.map(time => {
                            const today = getTodayDateString();
                            let status = (selectedReminder.dosesTakenToday?.date === today) ? (selectedReminder.dosesTakenToday[time] || 'Pending') : 'Pending';
                            
                            if (status === 'Pending') {
                              const timeParts = parseTime(time); 
                              if (timeParts) {
                                const now = new Date();
                                const scheduleDate = new Date();
                                scheduleDate.setHours(timeParts.hour, timeParts.minute, 0, 0);
                                if (now > scheduleDate) status = 'Missed';
                              }
                            }

                            return (
                                <View key={time} style={{flexDirection:'row', justifyContent:'space-between', padding:10, borderBottomWidth:1, borderColor:'#eee'}}>
                                    <Text>{time}</Text>
                                    <Text style={{color: status==='Taken'?'green': status==='Missed'?'red':'orange', fontWeight:'bold'}}>{status}</Text>
                                </View>
                            )
                        })}

                        <View style={styles.modalBtnRow}>
                             {selectedReminder.doctorId === userID ? (
                                 <>
                                    <TouchableOpacity onPress={() => {
                                        setEditingReminderId(selectedReminder.id);
                                        setNewReminder({
                                            patientId: selectedReminder.patientId,
                                            medicine: selectedReminder.medicine,
                                            dosage: selectedReminder.dosage,
                                            supply: selectedReminder.initialSupply,
                                            description: selectedReminder.description
                                        });
                                        setTimes(selectedReminder.times || ['']);
                                        setViewModalVisible(false);
                                        setAddModalVisible(true);
                                    }} style={[styles.button, styles.editBtn]}><Text style={styles.buttonText}>Edit</Text></TouchableOpacity>
                                    
                                    <TouchableOpacity onPress={handleDeletePress} style={[styles.button, styles.cancelBtn]}><Text style={styles.buttonText}>Delete</Text></TouchableOpacity>
                                 </>
                             ) : (
                                 <TouchableOpacity onPress={handleDeletePress} style={[styles.button, styles.cancelBtn]}><Text style={styles.buttonText}>Unlink</Text></TouchableOpacity>
                             )}
                        </View>
                        <TouchableOpacity onPress={() => setViewModalVisible(false)} style={[styles.button, styles.closeBtn]}><Text style={styles.buttonText}>Close</Text></TouchableOpacity>
                    </ScrollView>
                )}
            </View>
        </View>
      </Modal>

      {/* 5. PROFILE MODAL (Updated Layout) */}
      <Modal visible={modalVisible} animationType="slide">
        <ScrollView style={styles.modalContainer}>
          <Text style={styles.modalTitle}>Profile</Text>
          
          <View style={styles.profile_personalHeader}>
            <TouchableOpacity onPress={isEditing ? pickImage : null} disabled={!isEditing}>
              {editUser.profilePic ? (
                <Image source={{ uri: editUser.profilePic }} style={styles.profile_modalProfilePic} />
              ) : (
                <View style={[styles.profile_modalProfilePic, styles.placeholderProfile]}>
                  <Text style={styles.placeholderText}>
                    {editUser.fullName ? editUser.fullName.charAt(0).toUpperCase() : 'G'}
                  </Text>
                </View>
              )}
               {isEditing && <Text style={{textAlign:'center', color:'#3498DB', fontSize:12}}>Change Photo</Text>}
            </TouchableOpacity>
            <View style={{ marginLeft: 15 }}>
              <Text style={styles.profile_modalName}>{user?.fullName}</Text>
              <Text style={styles.profile_DoctorID}>{user?.GuardianID}</Text>
            </View>
          </View>

          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Full Name</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.fullName} onChangeText={t => setEditUser({...editUser, fullName: t})} /> : <Text style={styles.profile_valueText}>{user?.fullName}</Text>}
          </View>
          
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Address</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.address} onChangeText={t => setEditUser({...editUser, address: t})} /> : <Text style={styles.profile_valueText}>{user?.address}</Text>}
          </View>
          
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Contact</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.contactNumber} onChangeText={t => setEditUser({...editUser, contactNumber: t})} /> : <Text style={styles.profile_valueText}>{user?.contactNumber}</Text>}
          </View>
          
          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Sex</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.sex} onChangeText={t => setEditUser({...editUser, sex: t})} /> : <Text style={styles.profile_valueText}>{user?.sex}</Text>}
          </View>

          <View style={styles.profile_detailRow}>
            <Text style={styles.profile_inputLabel}>Relationship to Patient</Text>
            {isEditing ? <TextInput style={styles.profile_input} value={editUser.relationship_to_patient} onChangeText={t => setEditUser({...editUser, relationship_to_patient: t})} /> : <Text style={styles.profile_valueText}>{user?.relationship_to_patient}</Text>}
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, marginBottom:40 }}>
            {!isEditing ? (
              <>
                <TouchableOpacity onPress={() => setIsEditing(true)} style={styles.profile_editBtn}><Text style={styles.profile_buttonText}>Edit</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => setModalVisible(false)} style={styles.profile_closeBtn}><Text style={styles.profile_buttonText}>Close</Text></TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity onPress={handleSaveProfile} style={styles.profile_saveBtn} disabled={isSaving}><Text style={styles.profile_buttonText}>{isSaving ? 'Saving...' : 'Save'}</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => { setIsEditing(false); setEditUser(user); setNewProfilePic(null); }} style={styles.profile_cancelBtn}><Text style={styles.profile_buttonText}>Cancel</Text></TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </Modal>

    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F7F9' },
  centerLoader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  homeHeader: { 
    flexDirection: 'row', 
    alignItems: 'center', 
    justifyContent: 'flex-start',
    paddingHorizontal: 20, 
    paddingVertical: 20, 
    backgroundColor: '#4A90E2', 
    paddingTop: Platform.OS === 'ios' ? 60 : 40, 
    borderBottomLeftRadius:20, 
    borderBottomRightRadius:20,
    position: 'relative'
  },
  profileSection: { flexDirection: 'row', alignItems: 'center' },
  homeProfilePic: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: 'white' },
  profileTextContainer: { marginLeft: 12 },
  profileName: { color: 'white', fontWeight: 'bold', fontSize: 16 },
  profileRole: { color: 'white', fontSize: 12, opacity: 0.9 },
  
  homeDropdown: { 
    position: 'absolute', 
    top: 100, 
    left: 20, 
    backgroundColor: 'white', 
    padding: 10, 
    borderRadius: 10, 
    elevation: 5, 
    zIndex:999,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    minWidth: 150,
  },
  dropdownItem: { padding: 12, borderBottomWidth: 1, borderColor: '#f0f0f0' },
  dropdownText: { fontSize: 15, color: '#333' },
  
  searchContainer: { flexDirection: 'row', backgroundColor: 'white', margin: 15, padding: 10, borderRadius: 10, alignItems: 'center', elevation: 2 },
  searchBar: { marginLeft: 10, flex: 1 },
  
  reminderItemContainer: { backgroundColor: 'white', padding: 15, borderRadius: 10, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between', elevation: 2 },
  reminderInfoContainer: { flex: 1 },
  reminderPatientName: { fontWeight: 'bold', fontSize: 16 },
  reminderMedicine: { color: '#555' },
  viewButton: { backgroundColor: '#EAF2FD', padding: 8, borderRadius: 15 },
  viewButtonText: { color: '#4A90E2', fontWeight: 'bold' },
  
  fab: { position: 'absolute', bottom: 30, right: 30, width: 60, height: 60, borderRadius: 30, backgroundColor: '#4A90E2', justifyContent: 'center', alignItems: 'center', elevation: 5 },
  fabDropdown: { position: 'absolute', bottom: 100, right: 30, backgroundColor: 'white', padding: 10, borderRadius: 10, elevation: 5, width: 180 },
  fabDropdownItem: { flexDirection: 'row', alignItems: 'center', padding: 10, borderBottomWidth: 1, borderColor: '#eee' },
  fabDropdownText: { marginLeft: 10 },

  modalContainer: { flex: 1, padding: 20, backgroundColor: '#F4F7F9' },
  modalTitle: { fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, marginTop: 10 },
  formLabel: { fontWeight: 'bold', marginTop: 15, marginBottom: 5, fontSize: 14, color: '#333' },
  formInput: { backgroundColor: 'white', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#ddd', fontSize: 15 },
  
  modalBtnRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20 },
  button: { flex: 1, padding: 15, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginHorizontal: 5, minHeight: 50 },
  buttonText: { color: 'white', fontWeight: 'bold', fontSize: 16, textAlign: 'center' },
  saveBtn: { backgroundColor: '#2ECC71' },
  cancelBtn: { backgroundColor: '#E74C3C' },
  editBtn: { backgroundColor: '#3498DB' },
  
  closeBtn: { 
    backgroundColor:'#95A5A6', 
    marginTop: 15,
    padding: 15,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    width: '100%',
  },

  viewModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  viewModalContainer: { width: '90%', backgroundColor: 'white', borderRadius: 20, padding: 20, maxHeight: '80%' },
  viewModalTitle: { fontSize: 22, fontWeight: 'bold', textAlign: 'center', color: '#333' },
  viewModalSubtitle: { fontSize: 16, textAlign: 'center', color: '#666', marginBottom: 20, marginTop: 5 },
  viewSupplyContainer: { alignItems: 'center', backgroundColor: '#f9f9f9', padding: 15, borderRadius: 10, marginBottom: 15 },
  
  viewDetailRow: { 
    flexDirection: 'row', 
    justifyContent: 'space-between', 
    paddingVertical: 10, 
    borderBottomWidth: 1, 
    borderColor: '#eee',
    width: '100%',
  },
  viewLabel: { fontWeight: 'bold', color: '#555', width: '30%' },
  viewValue: { color: '#333', width: '65%', textAlign: 'right' },

  linkModalContainer: { width: '80%', backgroundColor: 'white', borderRadius: 15, padding: 20 },
  
  timeSlotContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  timeInput: { flex: 1, backgroundColor: 'white', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#ddd', fontSize: 15 },
  addTimeButton: { alignSelf: 'center', marginTop: 10, padding: 8 },
  addTimeText: { color: '#4A90E2', fontWeight: 'bold', fontSize: 15 },

  patientSelectButton: { backgroundColor: 'white', padding: 15, borderRadius: 5, borderWidth: 1, borderColor: '#ddd', marginTop: 5 },
  patientListItem: { padding: 15, backgroundColor: '#f9f9f9', borderBottomWidth: 1, borderColor: '#eee' },
  patientListName: { fontWeight: 'bold' },
  emptyListText: { textAlign: 'center', marginTop: 50, color: '#777' },

  // Profile Specific Styles
  profile_personalHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 20, backgroundColor: 'white', padding: 15, borderRadius: 10 },
  profile_modalProfilePic: { width: 80, height: 80, borderRadius: 40 },
  profile_modalName: { fontSize: 20, fontWeight: 'bold' },
  profile_DoctorID: { color: '#666', fontSize: 14, marginTop: 4 },
  profile_detailRow: { marginBottom: 15, backgroundColor: 'white', padding: 15, borderRadius: 8 },
  profile_inputLabel: { fontWeight: 'bold', color: '#555', marginBottom: 8 },
  profile_input: { backgroundColor: '#f9f9f9', padding: 12, borderWidth: 1, borderColor: '#ddd', borderRadius: 5, fontSize: 15 },
  profile_valueText: { paddingVertical: 10, fontSize: 16, color: '#333' },
  profile_editBtn: { backgroundColor: '#3498DB', padding: 12, borderRadius: 8, flex: 1, alignItems: 'center', marginRight: 5 },
  profile_saveBtn: { backgroundColor: '#2ECC71', padding: 12, borderRadius: 8, flex: 1, alignItems: 'center', marginRight: 5 },
  profile_cancelBtn: { backgroundColor: '#E74C3C', padding: 12, borderRadius: 8, flex: 1, alignItems: 'center' },
  profile_closeBtn: { backgroundColor: '#95A5A6', padding: 12, borderRadius: 8, flex: 1, alignItems: 'center' },
  profile_buttonText: { color: 'white', fontWeight: 'bold', fontSize: 15 },

  placeholderProfile: { backgroundColor: '#4A90E2', justifyContent: 'center', alignItems: 'center' },
  placeholderText: { color: 'white', fontSize: 20, fontWeight: 'bold' },
});