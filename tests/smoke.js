// Simulator-only entry point. Exercise a watch link without a signed-in account.
import { Linking } from "react-native";
import "../index";
Linking.getInitialURL = async () => "com.jakesap.reelplayer://watch?v=jNQXAC9IVRw";
