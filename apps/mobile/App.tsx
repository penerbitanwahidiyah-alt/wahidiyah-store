import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OrgProvider } from './src/OrgContext';
import {
  HomeScreen,
  InfoScreen,
  OrganizationsScreen,
  SalesScreen,
  StockScreen,
} from './src/screens/screens';
import { colors, radius } from './src/theme';

const Tab = createBottomTabNavigator();

const TAB_ICONS: Record<string, string> = {
  Beranda: '⌂',
  Organisasi: '▦',
  Penjualan: '▤',
  Stok: '▣',
  Info: 'ⓘ',
};

/** Aplikasi publik read-only: tanpa login, tanpa registrasi, tanpa fitur tulis. */
export default function App() {
  return (
    <SafeAreaProvider>
      <OrgProvider>
        <NavigationContainer>
          <Tab.Navigator
            screenOptions={({ route }) => ({
              headerShown: true,
              headerTitle: route.name,
              headerTitleAlign: 'left',
              headerStyle: {
                backgroundColor: colors.bg,
                elevation: 0,
                shadowOpacity: 0,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                height: 64,
              },
              headerTitleStyle: {
                color: colors.text,
                fontSize: 19,
                fontWeight: '700',
              },

              tabBarShowLabel: false,
              tabBarActiveTintColor: colors.text,
              tabBarInactiveTintColor: '#A1A1AA',
              tabBarHideOnKeyboard: true,

              tabBarStyle: {
                position: 'absolute',
                left: 16,
                right: 16,
                bottom: 12,
                height: 66,
                paddingHorizontal: 6,
                paddingVertical: 7,
                backgroundColor: '#0A0A0A',
                borderTopWidth: 0,
                borderRadius: 28,
                elevation: 12,
                shadowColor: '#000000',
                shadowOpacity: 0.18,
                shadowRadius: 14,
                shadowOffset: { width: 0, height: 5 },
              },

              tabBarItemStyle: {
                borderRadius: 22,
                marginHorizontal: 2,
              },

              tabBarActiveBackgroundColor: '#FFFFFF',

              tabBarIcon: ({ focused, color }) => (
                <View
                  style={{
                    width: '100%',
                    height: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 22,
                  }}
                >
                  <Text
                    style={{
                      color: focused ? colors.text : color,
                      fontSize: 25,
                      fontWeight: focused ? '700' : '400',
                    }}
                  >
                    {TAB_ICONS[route.name]}
                  </Text>
                </View>
              ),
            })}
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