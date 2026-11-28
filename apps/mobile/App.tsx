import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OrgProvider } from './src/OrgContext';
import {
  HomeScreen,
  InfoScreen,
  OrganizationsScreen,
  SalesScreen,
  StockScreen,
} from './src/screens/screens';

const Tab = createBottomTabNavigator();

/** Aplikasi publik read-only: tanpa login, tanpa registrasi, tanpa fitur tulis (PUB-1, PUB-2). */
export default function App() {
  return (
    <SafeAreaProvider>
      <OrgProvider>
        <NavigationContainer>
          <Tab.Navigator
            screenOptions={{
              headerTitleAlign: 'center',
              tabBarActiveTintColor: '#0A0A0B',
              tabBarLabelStyle: { fontSize: 12 },
            }}
          >
            <Tab.Screen name="Beranda" component={HomeScreen} />
            <Tab.Screen name="Organisasi" component={OrganizationsScreen} />
            <Tab.Screen name="Penjualan" component={SalesScreen} />
            <Tab.Screen name="Stok" component={StockScreen} />
            <Tab.Screen name="Info" component={InfoScreen} />
          </Tab.Navigator>
        </NavigationContainer>
        <StatusBar style="dark" />
      </OrgProvider>
    </SafeAreaProvider>
  );
}
