import "./lib/polyfill";
import { lazy, StrictMode, Suspense, useMemo, type ReactNode } from "react";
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
import { Skeleton } from "./components/ui";

// the feed ships in the first download; every other page loads when it is first opened
const Story = lazy(() => import("./pages/Story").then((m) => ({ default: m.Story })));
const Question = lazy(() => import("./pages/Question").then((m) => ({ default: m.Question })));
const Market = lazy(() => import("./pages/Market").then((m) => ({ default: m.Market })));
const Portfolio = lazy(() => import("./pages/Portfolio").then((m) => ({ default: m.Portfolio })));
const Sources = lazy(() => import("./pages/Sources").then((m) => ({ default: m.Sources })));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const Leaders = lazy(() => import("./pages/Leaders").then((m) => ({ default: m.Leaders })));
const page = (el: ReactNode) => <Suspense fallback={<Skeleton rows={4} />}>{el}</Suspense>;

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
                <Route element={<Layout />}>
                  <Route index element={<Feed />} />
                  <Route path="story/:id" element={page(<Story />)} />
                  <Route path="q/:id" element={page(<Question />)} />
                  <Route path="market/:id" element={page(<Market />)} />
                  <Route path="portfolio" element={page(<Portfolio />)} />
                  <Route path="sources" element={page(<Sources />)} />
                  <Route path="admin" element={page(<Admin />)} />
                  <Route path="leaders" element={page(<Leaders />)} />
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
