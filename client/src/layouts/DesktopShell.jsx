import React from 'react';
import { useTheme } from '../contexts/ThemeContext';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import { OfflineBanner, DemoSafeBanner } from '../components/ui/StateViews';

export default function DesktopShell({ currentPage, onNavigate, children }) {
  const { isDark } = useTheme();

  return (
    <div
      className={`min-h-screen ${
        isDark ? 'bg-[#070b14] text-slate-100' : 'bg-slate-100 text-slate-900'
      } flex flex-col selection:bg-cyan-500 selection:text-white font-['Plus_Jakarta_Sans',sans-serif] transition-colors duration-300`}
    >
      <Navbar onNavigate={onNavigate} currentPage={currentPage} />
      <OfflineBanner />
      <DemoSafeBanner onSwitchRole={() => onNavigate('dashboard')} />

      <div className="flex flex-1 relative min-w-0">
        <Sidebar currentPage={currentPage} onNavigate={onNavigate} />
        <main className="flex-1 min-w-0 p-5 md:p-6 max-w-7xl mx-auto w-full pb-8">
          {children}
        </main>
      </div>
    </div>
  );
}
