import "./lib/polyfill";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./index.css";
import { RPC_URL } from "./lib/config";
import { Layout } from "./components/Layout";
import { Feed } from "./pages/Feed";
import { Story } from "./pages/Story";
import { Market } from "./pages/Market";
import { Portfolio } from "./pages/Portfolio";
import { Sources } from "./pages/Sources";
import { Admin } from "./pages/Admin";
import { Leaders } from "./pages/Leaders";
import { Embed } from "./pages/Embed";

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 1 } } });

function App() {
  const wallets = useMemo(() => [], []); // Wallet Standard wallets (Phantom, Solflare, Backpack) are auto-detected
  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <QueryClientProvider client={qc}>
            <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <Routes>
                <Route path="embed/:id" element={<Embed />} />
                <Route element={<Layout />}>
                  <Route index element={<Feed />} />
                  <Route path="story/:id" element={<Story />} />
                  <Route path="market/:id" element={<Market />} />
                  <Route path="portfolio" element={<Portfolio />} />
                  <Route path="sources" element={<Sources />} />
                  <Route path="admin" element={<Admin />} />
                  <Route path="leaders" element={<Leaders />} />
                </Route>
              </Routes>
            </BrowserRouter>
          </QueryClientProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
