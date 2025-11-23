// REMOVE or COMMENT OUT this import:
// import { NavigationContainer } from '@react-navigation/native'; 
import { createNativeStackNavigator } from '@react-navigation/native-stack';

// Keep your screen imports...
import DoctorRegistrationForm from './Accounts/doctor_registration';
import GuardianRegistrationForm from './Accounts/guardian_registration';
import LoginForm from './Accounts/login';
import PatientRegistrationForm from './Accounts/patient_registration';
import ChooseRole from './Accounts/roles';
import DoctorHome from './Doctor/doctor_homepage';
import GuardianHome from './Gaurdian/guardian_homepage';
import UserHome from './Patient/patient_homepage';
const Stack = createNativeStackNavigator();

export default function App() {
  return (
    // DELETE <NavigationContainer>
      <Stack.Navigator initialRouteName="login">
         <Stack.Screen name="login" component={LoginForm} />
        <Stack.Screen name="ChooseRole" component={ChooseRole} />
        <Stack.Screen name="DoctorRegistrationForm" component={DoctorRegistrationForm} />
        <Stack.Screen name="PatientRegistrationForm" component={PatientRegistrationForm} />
        <Stack.Screen name="GuardianRegistrationForm" component={GuardianRegistrationForm} />

          <Stack.Screen name="doctor_homepage" component={DoctorHome} />

                 <Stack.Screen name="guardian_homepage" component={GuardianHome} />
                    <Stack.Screen name="patient_homepage" component={UserHome} />
      </Stack.Navigator>
    // DELETE </NavigationContainer>
  );
}