import { bootstrap } from "@/lib/server/studio";
import { WorkspaceProvider } from "@/lib/hooks/use-workspace";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const data = await bootstrap();
  return (
    <WorkspaceProvider initialData={data}>
      <div className="flex min-h-dvh">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <main
            id="main"
            className="w-full max-w-[1240px] flex-1 px-4 py-6 sm:px-6"
          >
            {children}
          </main>
        </div>
      </div>
    </WorkspaceProvider>
  );
}
