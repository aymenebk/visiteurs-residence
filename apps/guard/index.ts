// App entry. When Android wakes the app without a screen, expo-router never loads the route files:
// the background task must be defined here, before the router (005:T018).
import "./src/offline/sync/background";
import "expo-router/entry";
