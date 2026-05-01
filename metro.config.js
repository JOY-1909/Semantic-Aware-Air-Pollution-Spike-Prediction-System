const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const config = getDefaultConfig(__dirname);

// Ensure the resolver handles all standard extensions for compatibility with chart libraries
config.resolver.sourceExts = [...config.resolver.sourceExts, "mjs", "cjs", "js", "jsx", "ts", "tsx"];

module.exports = withNativeWind(config, { input: "./global.css" });
