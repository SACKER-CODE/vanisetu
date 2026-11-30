import { Navigate, Route, Routes } from "react-router-dom";
import { AnnouncerProvider } from "./delivery/announcer";
import Call from "./pages/Call";
import CallEnd from "./pages/CallEnd";
import Home from "./pages/Home";
import Lobby from "./pages/Lobby";
import PreferencesPage from "./pages/Preferences";
import TeachSigns from "./pages/TeachSigns";
import { PreferencesProvider } from "./state/preferences";
import { TranscriptProvider } from "./state/transcript";

export default function App() {
  return (
    <PreferencesProvider>
      <TranscriptProvider>
        <AnnouncerProvider>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/preferences" element={<PreferencesPage />} />
            <Route path="/lobby/:code" element={<Lobby />} />
            <Route path="/call/:code" element={<Call />} />
            <Route path="/end" element={<CallEnd />} />
            <Route path="/teach" element={<TeachSigns />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AnnouncerProvider>
      </TranscriptProvider>
    </PreferencesProvider>
  );
}
