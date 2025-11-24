import { Stack, useRouter } from 'expo-router'; // <--- 1. IMPORT
import { StyleSheet, Text, View } from 'react-native';
import { Button } from 'react-native-paper';

export default function ChooseRole() { // <--- 2. REMOVED navigation prop
  const router = useRouter(); // <--- 3. INITIALIZE router

  return (
    <View style={styles.container}>
      {/* Optional: Hide Header if needed */}
      <Stack.Screen options={{ headerShown: false }} />

      <Text style={styles.title}>Select Your Role</Text>

      <Button
        mode="contained"
        style={styles.button}
        // 4. USE router.push with the correct file path
        onPress={() => router.push("/Accounts/doctor_registration")}
      >
        Doctor
      </Button>

      <Button
        mode="contained"
        style={styles.button}
        onPress={() => router.push("/Accounts/patient_registration")}
      >
        Patient
      </Button>

      <Button
        mode="contained"
        style={styles.button}
        onPress={() => router.push("/Accounts/guardian_registration")}
      >
        Guardian
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: '#f0f4f7' },
  title: { fontSize: 28, fontWeight: 'bold', marginBottom: 40, color: '#3b5998' },
  button: { width: '80%', paddingVertical: 10, marginVertical: 10, borderRadius: 10 },
});