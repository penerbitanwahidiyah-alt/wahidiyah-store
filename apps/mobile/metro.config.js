// Aplikasi mobile berdiri sendiri (di luar pnpm workspace): instal dengan `npm install` di folder ini.
const { getDefaultConfig } = require('expo/metro-config');
module.exports = getDefaultConfig(__dirname);
