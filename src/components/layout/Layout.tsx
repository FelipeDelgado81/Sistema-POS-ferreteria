import React from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Navbar from './Navbar';
import AvisoRespaldo from './AvisoRespaldo';
import AvisoBoletas from './AvisoBoletas';

export default function Layout() {
  return (
    <div className="flex h-screen bg-asr-background overflow-hidden font-sans text-asr-text">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <Navbar />
        <AvisoRespaldo />
        <AvisoBoletas />
        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
