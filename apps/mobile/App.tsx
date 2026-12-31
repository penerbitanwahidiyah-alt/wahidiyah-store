import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Dock } from './src/components/Dock';
import { OrgProvider } from './src/OrgContext';
import {
  HomeScreen,
  InfoScreen,
  OrganizationsScreen,
  SalesScreen,
  StockScreen,
} from './src/screens/screens';
import { colors } from './src/theme';

const Tab = createBottomTabNavigator();

/** Aplikasi publik read-only: tanpa login, tanpa registrasi, tanpa fitur tulis. */
export default function App() {
  return (
    <SafeAreaProvider>
      <OrgProvider>
        <NavigationContainer>
          <Tab.Navigator
            tabBar={(props) => <Dock {...props} />}
            screenOptions={{
              headerTitleAlign: 'left',
              headerStyle: {
                backgroundColor: colors.bg,
                elevation: 0,
                shadowOpacity: 0,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
              },
              headerTitleStyle: { color: colors.text, fontSize: 16, fontWeight: '600' },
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
