import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import { deleteUser } from 'firebase/auth';
import {
    collection,
    deleteDoc,
    doc, getDoc,
    getDocs, increment,
    query,
    updateDoc,
    where,
    writeBatch
} from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    AppState,
    FlatList,
    Image,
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
import { auth, db } from '../../firebaseconfig';
import SupplyCircle from '../Doctor/SupplyCircle';

// ====================================================================
// = 1. NOTIFICATION HANDLER SETUP =
// ====================================================================
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,    
    shouldShowBanner: true, 
    shouldShowList: true,   
    shouldPlaySound: true, 
    shouldSetBadge: false,
  }),
});

// Helper: Parse "8:00 AM" to { hour: 8, minute: 0 }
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

// ====================================================================
// = COMPONENT: PatientReminderItem =
// ====================================================================
function PatientReminderItem({ item, onViewPress }) {
  let status = item.status;
  let statusStyle = styles.doseOngoing; 
  
  if (status === 'Taken') statusStyle = styles.doseTaken;
  else if (status === 'Missed') statusStyle = styles.doseMissed;

  return (
    <TouchableOpacity onPress={onViewPress} style={styles.reminderCard}>
      <View style={styles.reminderInfo}>
        <Text style={styles.reminderMedicine}>{item.medicineName}</Text>
        <Text style={styles.reminderDosage}>{item.dosage}</Text>
        {/* Pinapakita kung Doctor or Guardian ang nag-set */}
        <Text style={styles.reminderDoctor}>
            {item.doctorName === 'Guardian' ? "Set by: Guardian" : `Dr. ${item.doctorName}`}
        </Text> 
      </View>
      <View style={styles.reminderActions}>
        <View style={[styles.doseStatusBadge, statusStyle.container]}>
          <Text style={statusStyle.text}>{item.status}</Text>
        </View>
        <Text style={styles.reminderTimeText}>{item.scheduledTime}</Text>
      </View>
    </TouchableOpacity>
  );
}

// ====================================================================
// = MAIN SCREEN =
// ====================================================================
export default function UserHome({ route, navigation }) {
  const { userID } = route.params;
  const [user, setUser] = useState(null);
  
  // UI States
  const [modalVisible, setModalVisible] = useState(false);
  const [dropdownVisible, setDropdownVisible] = useState(false);
  const [editUser, setEditUser] = useState({});
  const [isEditing, setIsEditing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Data States
  const [dosesForToday, setDosesForToday] = useState([]);
  const [takenCount, setTakenCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const [viewModalVisible, setViewModalVisible] = useState(false);
  const [selectedDose, setSelectedDose] = useState(null);
  const [isMarkingAsTaken, setIsMarkingAsTaken] = useState(false); // GAGAMITIN NA NATIN ITO
  const [searchQuery, setSearchQuery] = useState('');
  const [filteredDoses, setFilteredDoses] = useState([]);

  // Ref para sa Notification Listener
  const responseListener = useRef();
  const notificationListener = useRef();

  // ==========================================================
  // = 2. ANDROID CHANNEL & TTS LISTENERS (FIXED CLEANUP) =
  // ==========================================================
  useEffect(() => {
    // A. Android Channel Config
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      });
    }

    // B. Listener 1: Kapag TINAP ang notification (Background -> Open)
    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
      const body = response.notification.request.content.body;
      Speech.stop();
      Speech.speak(body, { language: 'en-US', rate: 0.9 });
    });

    // C. Listener 2: Kapag NATANGGAP habang NAKABUKAS ang app (Foreground)
    notificationListener.current = Notifications.addNotificationReceivedListener(notification => {
      const body = notification.request.content.body;
      Speech.stop();
      Speech.speak(body, { language: 'en-US', rate: 0.9 });
    });

    // D. CLEANUP (FIXED: Using .remove() method)
    return () => {
      if (responseListener.current) {
        responseListener.current.remove();
      }
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
    };
  }, []);

  // ==========================================================
  // = 3. SMART SCHEDULE ALARMS (NO INSTANT NOTIFY) =
  // ==========================================================
 // ==========================================================
  // = 3. SMART SCHEDULE ALARMS (FIXED: EXACT DATE TRIGGER) =
  // ==========================================================
  const scheduleAlarms = useCallback(async (fetchedDoses) => {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return;

    // Cancel old ones to avoid duplicates
    await Notifications.cancelAllScheduledNotificationsAsync();
    
    const now = new Date();

    fetchedDoses.forEach(async (dose) => {
        // Check 1: Dapat 'Ongoing' at may supply
        if (dose.status !== 'Ongoing' || dose.currentSupply <= 0) return;

        const timeParts = parseTime(dose.scheduledTime);
        if (!timeParts) return;

        // Check 2: Schedule Time
        const triggerDate = new Date(); // Kukunin ang date ngayon
        triggerDate.setHours(timeParts.hour, timeParts.minute, 0, 0); // I-set ang oras (e.g., 2:00:00 PM)

        // Check 3: IMPORTANT! Kung nakalipas na ang oras, WAG i-schedule.
        // Halimbawa: Login ka ng 2:01 PM, ang reminder ay 2:00 PM -> HINDI na magno-notify.
        if (triggerDate <= now) {
            console.log("Skipping past reminder:", dose.medicineName);
            return;
        }

        console.log("Scheduling for:", triggerDate.toLocaleTimeString());

        // Schedule FUTURE Notification only
        await Notifications.scheduleNotificationAsync({
            content: {
                title: "Medication Reminder 💊",
                body: `Time to take your ${dose.medicineName} (${dose.dosage}). Check your dashboard.`,
                sound: 'default',
                data: { doseId: dose.id }, 
            },
            // --- FIX: Gamitin ang 'triggerDate' mismo imbes na hour/minute object ---
            trigger: triggerDate, 
        });
    });
  }, []);

  // ==========================================================
  // = 4. UNIFIED DATA FETCHING (Doctor + Guardian) =
  // ==========================================================
  const fetchData = useCallback(async () => {
    setIsLoading(true);
    const today = getTodayDateString(); 
    
    // A. Get User Info
    try {
      const docRef = doc(db, "Users", userID);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setUser(docSnap.data());
        setEditUser(docSnap.data());
      } else {
        Alert.alert("Error", "User not found");
        navigation.navigate("LoginForm");
        return;
      }
    } catch { 
        // Removed 'error' variable to fix warning
        console.log("Error fetching user");
    }

    // B. Get Reminders (Unified Query)
    try {
      const remindersQuery = query(collection(db, "Reminders"), where("patientId", "==", userID));
      const querySnapshot = await getDocs(remindersQuery);
      
      const batch = writeBatch(db); 
      let todayDoses = []; 
      const now = new Date();
      const creatorNames = {}; 

      for (const reminderDoc of querySnapshot.docs) {
        const reminder = reminderDoc.data();
        const reminderId = reminderDoc.id;

        // Identify Creator Name (Doctor or Guardian)
        let creatorName = 'Unknown';
        const creatorId = reminder.doctorId;

        if (creatorId) {
          if (!creatorNames[creatorId]) { 
            const creatorDoc = await getDoc(doc(db, "Users", creatorId));
            if (creatorDoc.exists()) {
               const cData = creatorDoc.data();
               creatorNames[creatorId] = cData.role === 'Guardian' ? 'Guardian' : cData.fullName;
            }
          }
          creatorName = creatorNames[creatorId] || 'Unknown';
        }

        const reminderTimes = Array.isArray(reminder.times) ? reminder.times : [];

        // Reset daily tracking
        if (!reminder.dosesTakenToday || reminder.dosesTakenToday.date !== today) {
          const newDosesTaken = { date: today };
          reminderTimes.forEach(time => { newDosesTaken[time] = "Ongoing"; });
          batch.update(reminderDoc.ref, { dosesTakenToday: newDosesTaken });
          reminder.dosesTakenToday = newDosesTaken; 
        }

        // Process individual doses
        reminderTimes.forEach(time => { 
          let status = reminder.dosesTakenToday[time]; 

          // Logic para sa "Missed" (5 min grace period)
          if (status === "Ongoing") {
            const timeParts = parseTime(time);
            if (timeParts) {
              const scheduleTime = new Date();
              scheduleTime.setHours(timeParts.hour, timeParts.minute, 0, 0);
              const deadlineTime = new Date(scheduleTime.getTime()); 
              deadlineTime.setMinutes(scheduleTime.getMinutes() + 5); 

              if (now > deadlineTime) { 
                status = "Missed"; 
                batch.update(reminderDoc.ref, { [`dosesTakenToday.${time}`]: "Missed" });
              }
            }
          }

          todayDoses.push({
            id: `${reminderId}_${time}`, 
            reminderId: reminderId,
            medicineName: reminder.medicine,
            dosage: reminder.dosage,
            scheduledTime: time,
            status: status,
            doctorName: creatorName, 
            currentSupply: reminder.currentSupply, 
            initialSupply: reminder.initialSupply,
            description: reminder.description || 'None'
          });
        });
      }
      
      await batch.commit(); 
      
      setTakenCount(todayDoses.filter(d => d.status === 'Taken').length);
      setMissedCount(todayDoses.filter(d => d.status === 'Missed').length);
      
      todayDoses.sort((a, b) => {
        const timeA = parseTime(a.scheduledTime);
        const timeB = parseTime(b.scheduledTime);
        if (!timeA) return 1;
        if (!timeB) return -1;
        if (timeA.hour !== timeB.hour) return timeA.hour - timeB.hour;
        return timeA.minute - timeB.minute;
      });

      setDosesForToday(todayDoses);
      setFilteredDoses(todayDoses);
      
      scheduleAlarms(todayDoses);

    } catch (error) {
      console.error("Error fetching reminders:", error);
    }
    setIsLoading(false);
  }, [userID, scheduleAlarms, navigation]);

  // Initial Load & App State Listener
  useEffect(() => {
    fetchData();
    const appStateSubscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active') fetchData(); 
    });
    return () => appStateSubscription.remove();
  }, [fetchData]);

  // Search Filter
  useEffect(() => {
    if (searchQuery === '') {
      setFilteredDoses(dosesForToday);
    } else {
      const lower = searchQuery.toLowerCase();
      const filtered = dosesForToday.filter(d =>
        d.medicineName.toLowerCase().includes(lower) ||
        d.doctorName.toLowerCase().includes(lower)
      );
      setFilteredDoses(filtered);
    }
  }, [searchQuery, dosesForToday]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await fetchData(); 
    setIsRefreshing(false);
  }, [fetchData]); 

  // Actions
  const handleMarkAsTaken = async () => {
    if (!selectedDose) return; 
    if (selectedDose.currentSupply <= 0) {
      Alert.alert("Out of Stock", "Supply is already empty.");
      return;
    }
    Speech.stop(); 
    setIsMarkingAsTaken(true); 
    try {
      const reminderDocRef = doc(db, "Reminders", selectedDose.reminderId);
      const batch = writeBatch(db);
      batch.update(reminderDocRef, { [`dosesTakenToday.${selectedDose.scheduledTime}`]: "Taken" });
      batch.update(reminderDocRef, { currentSupply: increment(-1) });
      await batch.commit();
      await fetchData(); 
      setViewModalVisible(false); 
    } catch { Alert.alert("Error", "Failed to update."); } // Removed error param
    setIsMarkingAsTaken(false); 
  };
  
  const handleMarkAsMissed = async () => {
    if (!selectedDose) return;
    Speech.stop(); 
    try {
      const reminderDocRef = doc(db, "Reminders", selectedDose.reminderId);
      await updateDoc(reminderDocRef, { [`dosesTakenToday.${selectedDose.scheduledTime}`]: "Missed" });
      await fetchData(); 
      setViewModalVisible(false); 
    } catch { Alert.alert("Error", "Failed to update."); } // Removed error param
  };

  const handleViewDetails = (item) => {
    setSelectedDose(item); 
    setViewModalVisible(true); 
  };

  const handleSave = async () => {
    try {
      const data = { ...editUser }; delete data.dateOfBirth;
      await updateDoc(doc(db, "Users", userID), data); 
      setUser(editUser); setIsEditing(false);
      Alert.alert("Success", "Profile updated!");
    } catch { Alert.alert("Error", "Failed to update."); } // Removed error param
  };

  const handleDeleteAccount = () => {
      Alert.alert("Delete Account", "This is permanent.", [{text:"Cancel"}, {text:"Delete", style:"destructive", onPress: async()=>{
          try {
              const u = auth.currentUser;
              if(u) { await deleteDoc(doc(db,"Users",userID)); await deleteUser(u); navigation.navigate("login"); }
          } catch(e) { Alert.alert("Error", e.message); }
      }}]);
  };

  const handleLogout = () => {
    Alert.alert("Logout", "Are you sure?", [{text:"Cancel"}, {text:"Logout", onPress:()=>navigation.navigate("login")}]);
  };

  if (!user || isLoading) return <View style={styles.loader}><ActivityIndicator size="large" color="#4A90E2"/></View>;

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.homeHeader}>
        <Text style={styles.appTitle}>Patient Dashboard</Text>
        <TouchableOpacity onPress={() => setDropdownVisible(!dropdownVisible)} style={styles.profileSection}>
          <Image source={{ uri: user.profilePic }} style={styles.homeProfilePic} />
          <View style={styles.profileTextContainer}>
            <Text style={styles.profileName}>{user.fullName}</Text>
            <Text style={styles.profileRole}>{user.role}</Text>
          </View>
        </TouchableOpacity>
        {dropdownVisible && (
          <View style={styles.homeDropdown}>
            <TouchableOpacity onPress={() => { setModalVisible(true); setDropdownVisible(false); }} style={styles.dropdownItem}><Text>Profile</Text></TouchableOpacity>
            <TouchableOpacity onPress={handleLogout} style={styles.dropdownItem}><Text>Logout</Text></TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color="#999" />
        <TextInput style={styles.searchBar} placeholder="Search..." value={searchQuery} onChangeText={setSearchQuery}/>
      </View>

      {/* Stats */}
      <View style={styles.statsContainer}>
        <View style={styles.statBox}><Text style={styles.statNumber}>{dosesForToday.filter(d => d.status === 'Ongoing').length}</Text><Text style={styles.statLabel}>Ongoing</Text></View>
        <View style={styles.statBox}><Text style={[styles.statNumber, {color: '#2ECC71'}]}>{takenCount}</Text><Text style={styles.statLabel}>Taken</Text></View>
        <View style={styles.statBox}><Text style={[styles.statNumber, {color: '#E74C3C'}]}>{missedCount}</Text><Text style={styles.statLabel}>Missed</Text></View>
      </View>

      <FlatList
        data={filteredDoses} 
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <PatientReminderItem item={item} onViewPress={() => handleViewDetails(item)} />}
        ListHeaderComponent={<Text style={styles.listTitle}>Todays Schedule</Text>}
        ListEmptyComponent={<Text style={styles.emptyListText}>No reminders found.</Text>}
        contentContainerStyle={{ paddingHorizontal: 15, paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={['#4A90E2']} />}
      />

      {/* Profile Modal */}
      <Modal visible={modalVisible} animationType="slide">
        <ScrollView style={styles.modalContainer}>
          <Text style={styles.modalTitle}>Profile</Text>
          <View style={styles.profileHeader}>
            <Image source={{ uri: user.profilePic }} style={{width:80, height:80, borderRadius:40}} />
            <View style={{marginLeft:15}}><Text style={{fontSize:18, fontWeight:'bold'}}>{user.fullName}</Text><Text style={{color:'#555'}}>ID: {userID}</Text></View>
          </View>
          <View style={styles.inputGroup}><Text style={styles.label}>Name</Text>{isEditing ? <TextInput style={styles.input} value={editUser.fullName} onChangeText={t=>setEditUser({...editUser, fullName:t})}/> : <Text style={styles.value}>{editUser.fullName}</Text>}</View>
          <View style={styles.inputGroup}><Text style={styles.label}>Address</Text>{isEditing ? <TextInput style={styles.input} value={editUser.address} onChangeText={t=>setEditUser({...editUser, address:t})}/> : <Text style={styles.value}>{editUser.address}</Text>}</View>
          <View style={styles.inputGroup}><Text style={styles.label}>Contact</Text>{isEditing ? <TextInput style={styles.input} value={editUser.contactNumber} onChangeText={t=>setEditUser({...editUser, contactNumber:t})}/> : <Text style={styles.value}>{editUser.contactNumber}</Text>}</View>
          
          <View style={{flexDirection:'row', marginTop:20}}>
             {!isEditing ? <TouchableOpacity onPress={()=>setIsEditing(true)} style={[styles.btn, styles.editBtn]}><Text style={styles.btnTxt}>Edit</Text></TouchableOpacity> : 
             <><TouchableOpacity onPress={handleSave} style={[styles.btn, styles.saveBtn]}><Text style={styles.btnTxt}>Save</Text></TouchableOpacity>
             <TouchableOpacity onPress={()=>{setIsEditing(false); setEditUser(user);}} style={[styles.btn, styles.cancelBtn]}><Text style={styles.btnTxt}>Cancel</Text></TouchableOpacity></>}
          </View>
          <TouchableOpacity onPress={()=>setModalVisible(false)} style={[styles.btn, styles.closeBtn]}><Text style={styles.btnTxt}>Close</Text></TouchableOpacity>
          <TouchableOpacity onPress={handleDeleteAccount} style={{marginTop:30, alignSelf:'center'}}><Text style={{color:'red'}}>Delete Account</Text></TouchableOpacity>
        </ScrollView>
      </Modal>

      {/* View Modal */}
      <Modal visible={viewModalVisible} animationType="slide" transparent={true}>
        <View style={styles.overlay}>
          <View style={styles.popup}>
            {selectedDose && (
                <>
                  <Text style={styles.popupTitle}>{selectedDose.medicineName}</Text>
                  <Text style={{textAlign:'center', color:'#555'}}>Source: {selectedDose.doctorName === 'Guardian' ? 'Guardian' : `Dr. ${selectedDose.doctorName}`}</Text>
                  <View style={{alignItems:'center', marginVertical:15}}>
                    <SupplyCircle current={selectedDose.currentSupply} total={selectedDose.initialSupply} />
                    <Text>Left</Text>
                  </View>
                  <Text>Dosage: {selectedDose.dosage}</Text>
                  <Text>Time: {selectedDose.scheduledTime}</Text>
                  <Text>Notes: {selectedDose.description}</Text>
                  
                  {selectedDose.status === 'Ongoing' && (
                      <View style={{flexDirection:'row', marginTop:20, justifyContent:'space-between'}}>
                          <TouchableOpacity 
                            onPress={handleMarkAsMissed} 
                            style={[styles.btn, styles.cancelBtn]}
                            disabled={isMarkingAsTaken}
                          >
                            <Text style={styles.btnTxt}>Skip</Text>
                          </TouchableOpacity>

                          {/* DITO GINAGAMIT ANG isMarkingAsTaken para sa loading state */}
                          <TouchableOpacity 
                            onPress={handleMarkAsTaken} 
                            style={[styles.btn, styles.saveBtn, isMarkingAsTaken && {opacity: 0.7}]}
                            disabled={isMarkingAsTaken}
                          >
                            <Text style={styles.btnTxt}>{isMarkingAsTaken ? "Saving..." : "Take"}</Text>
                          </TouchableOpacity>
                      </View>
                  )}
                </>
            )}
            <TouchableOpacity onPress={()=>setViewModalVisible(false)} style={[styles.btn, styles.closeBtn, {marginTop:15}]}><Text style={styles.btnTxt}>Close</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F7F9' },
  loader: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  homeHeader: { flexDirection: 'row', justifyContent: 'space-between', padding: 20, backgroundColor: '#4A90E2', paddingTop: 50, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, alignItems: 'center' },
  appTitle: { color: 'white', fontSize: 20, fontWeight: 'bold' },
  homeProfilePic: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: 'white' },
  profileTextContainer: { marginLeft: 10 },
  profileName: { color: 'white', fontWeight: 'bold' },
  profileRole: { color: 'white', fontSize: 12 },
  profileSection: { flexDirection: 'row', alignItems: 'center' },
  homeDropdown: { position: 'absolute', top: 90, right: 20, backgroundColor: 'white', padding: 10, borderRadius: 10, elevation: 5, zIndex: 99 },
  dropdownItem: { padding: 10, borderBottomWidth: 1, borderColor: '#eee' },
  
  searchContainer: { flexDirection: 'row', backgroundColor: 'white', margin: 15, padding: 10, borderRadius: 10, alignItems: 'center' },
  searchBar: { marginLeft: 10, flex: 1 },
  
  statsContainer: { flexDirection: 'row', justifyContent: 'space-around', backgroundColor: 'white', margin: 15, padding: 15, borderRadius: 10 },
  statBox: { alignItems: 'center' },
  statNumber: { fontSize: 22, fontWeight: 'bold', color: '#4A90E2' },
  statLabel: { fontSize: 12, color: '#777' },

  listTitle: { fontSize: 18, fontWeight: 'bold', margin: 15 },
  emptyListText: { textAlign: 'center', marginTop: 30, color: '#888' },
  
  reminderCard: { backgroundColor: 'white', padding: 15, marginHorizontal: 15, marginBottom: 10, borderRadius: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reminderInfo: { flex: 1 },
  reminderMedicine: { fontSize: 16, fontWeight: 'bold' },
  reminderDosage: { color: '#555', fontSize: 12 },
  reminderDoctor: { color: '#4A90E2', fontSize: 11, marginTop: 4 },
  reminderActions: { alignItems: 'flex-end' },
  reminderTimeText: { fontWeight: 'bold', marginTop: 5 },
  doseStatusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  
  doseOngoing: { container: {backgroundColor:'#EAF2FD'}, text:{color:'#4A90E2', fontSize:12, fontWeight:'bold'} },
  doseTaken: { container: {backgroundColor:'#EAF7E8'}, text:{color:'#2ECC71', fontSize:12, fontWeight:'bold'} },
  doseMissed: { container: {backgroundColor:'#FDEFEF'}, text:{color:'#E74C3C', fontSize:12, fontWeight:'bold'} },

  modalContainer: { flex: 1, padding: 20, backgroundColor: '#F4F7F9' },
  modalTitle: { fontSize: 22, fontWeight: 'bold', textAlign: 'center', marginBottom: 20 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', padding: 15, borderRadius: 10, marginBottom: 20 },
  inputGroup: { backgroundColor: 'white', padding: 15, borderRadius: 8, marginBottom: 10, flexDirection: 'row', alignItems: 'center' },
  label: { fontWeight: 'bold', width: 80 },
  input: { flex: 1, borderBottomWidth: 1, borderColor: '#ccc' },
  value: { flex: 1 },

  btn: { flex: 1, padding: 12, borderRadius: 8, alignItems: 'center', marginHorizontal: 5 },
  btnTxt: { color: 'white', fontWeight: 'bold' },
  editBtn: { backgroundColor: '#3498DB' },
  saveBtn: { backgroundColor: '#2ECC71' },
  cancelBtn: { backgroundColor: '#E74C3C' },
  closeBtn: { backgroundColor: '#95A5A6', flex: 0, marginTop: 10 },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  popup: { width: '85%', backgroundColor: 'white', borderRadius: 15, padding: 20 },
  popupTitle: { fontSize: 20, fontWeight: 'bold', textAlign: 'center' },
});