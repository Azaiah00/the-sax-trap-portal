import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Login from './components/Login';
import Shell from './components/Shell';
import { DialogHost, Toasts } from './components/ui';
import { auth, onAuthChange } from './lib/api';
import { startTour } from './lib/sheets';
import { store, useStore } from './lib/store';

const Home = lazy(() => import('./sections/Home'));
const Beats = lazy(() => import('./sections/Beats'));
const BeatPage = lazy(() => import('./sections/BeatPage'));
const Queue = lazy(() => import('./sections/Queue'));
const PostPage = lazy(() => import('./sections/Post'));
const Calendar = lazy(() => import('./sections/Calendar'));
const Links = lazy(() => import('./sections/Links'));
const Tracker = lazy(() => import('./sections/Tracker'));
const Releases = lazy(() => import('./sections/Releases'));
const ReleasePage = lazy(() => import('./sections/ReleasePage'));
const Ideas = lazy(() => import('./sections/Ideas'));
const Brand = lazy(() => import('./sections/Brand'));
const ActivityPage = lazy(() => import('./sections/Activity'));
const Trash = lazy(() => import('./sections/Trash'));

function Boot({ error }: { error?: string }) {
  return (
    <div className="boot" role="status">
      <div className="stack" style={{ justifyItems: 'center', gap: 18 }}>
        <img src="/brand/wordmark-small.webp" alt="The Sax Trap" width={420} height={76} />
        {error ? <><p className="muted">{error}</p><button className="btn" onClick={() => store.load()}>Try again</button></> : <p className="label">Opening the room</p>}
      </div>
    </div>
  );
}

function Authed() {
  const ready = useStore((s) => !!s.state);
  const error = useStore((s) => s.loadError);
  useEffect(() => { store.load(); }, []);
  useEffect(() => {
    // the first sign-in on a device gets the short walk-through (never in automated browsers)
    if (ready && !navigator.webdriver && !localStorage.getItem('stp.toured')) { localStorage.setItem('stp.toured', '1'); setTimeout(startTour, 600); }
  }, [ready]);
  if (!ready) return <Boot error={error} />;
  return (
    <Shell>
      <Suspense fallback={<div className="skeleton" style={{ height: 220 }} />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/beats" element={<Beats />} />
          <Route path="/beats/:id" element={<BeatPage />} />
          <Route path="/queue" element={<Queue />} />
          <Route path="/post" element={<PostPage />} />
          <Route path="/calendar" element={<Calendar />} />
          <Route path="/links" element={<Links />} />
          <Route path="/tracker" element={<Tracker />} />
          <Route path="/releases" element={<Releases />} />
          <Route path="/releases/:id" element={<ReleasePage />} />
          <Route path="/ideas" element={<Ideas />} />
          <Route path="/brand" element={<Brand />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/trash" element={<Trash />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </Shell>
  );
}

export default function App() {
  const token = useSyncExternalStore(onAuthChange, () => auth.token);
  return (
    <BrowserRouter>
      {token ? <Authed /> : <Login />}
      <DialogHost />
      <Toasts />
    </BrowserRouter>
  );
}
