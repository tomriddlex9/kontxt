import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { Button } from "./button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "./card";
import {
  Table,
  TableCaption,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableFooter,
} from "./table";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbSeparator,
  BreadcrumbPage,
} from "./breadcrumb";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./tabs";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "./accordion";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "./collapsible";
import { Alert, AlertTitle, AlertDescription } from "./alert";
import { Skeleton } from "./skeleton";
import { Separator } from "./separator";
import { ScrollArea } from "./scroll-area";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "./resizable";
import {
  ChartContainer,
  ChartCaption,
  ChartTooltip,
  ChartTooltipContent,
  ChartLegend,
  ChartLegendContent,
  type ChartConfig,
} from "./chart";
import {
  SidebarProvider,
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarInset,
  SidebarTrigger,
} from "./sidebar";
const meta = {
  title: "UI/Layout",
  parameters: { layout: "padded", a11y: { manual: true } },
} satisfies Meta;
export default meta;
type Story = StoryObj;
export const Surface: Story = {
  render: () => (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle>Display settings</CardTitle>
        <CardDescription>A neutral themed surface.</CardDescription>
      </CardHeader>
      <CardContent>
        <p>There are no pending changes.</p>
      </CardContent>
      <CardFooter>
        <Button disabled>Save changes</Button>
      </CardFooter>
    </Card>
  ),
};
export const DataTable: Story = {
  render: () => (
    <Table>
      <TableCaption>
        Synthetic export counts for this component demonstration.
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Format</TableHead>
          <TableHead className="text-right">Count</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell>JSON</TableCell>
          <TableCell className="text-right tabular-nums">12</TableCell>
        </TableRow>
        <TableRow>
          <TableCell>Text</TableCell>
          <TableCell className="text-right tabular-nums">8</TableCell>
        </TableRow>
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right tabular-nums">20</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  ),
};
export const EmptyTable: Story = {
  render: () => (
    <Table>
      <TableCaption>New entries will appear here.</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Format</TableHead>
          <TableHead>Count</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableCell colSpan={2}>No exports yet.</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  ),
};
export const Breadcrumbs: Story = {
  render: () => (
    <Breadcrumb>
      <BreadcrumbList>
        <BreadcrumbItem>
          <BreadcrumbLink href="#home">Home</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink href="#settings">Settings</BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbPage>Display</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  ),
};
export const TabPanels: Story = {
  render: () => (
    <Tabs defaultValue="overview">
      <TabsList aria-label="Example views">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="details" count={2}>
          Details
        </TabsTrigger>
        <TabsTrigger value="unavailable" disabled>
          Unavailable
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overview">Overview panel</TabsContent>
      <TabsContent value="details">Details panel</TabsContent>
    </Tabs>
  ),
};
export const AccordionSections: Story = {
  render: () => (
    <Accordion type="single" collapsible className="max-w-lg">
      <AccordionItem value="one">
        <AccordionTrigger>How are changes saved?</AccordionTrigger>
        <AccordionContent>
          Use the Save action after reviewing your changes.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="disabled" disabled>
        <AccordionTrigger>Unavailable section</AccordionTrigger>
        <AccordionContent>Not currently available.</AccordionContent>
      </AccordionItem>
      <AccordionItem value="two">
        <AccordionTrigger>Can I cancel?</AccordionTrigger>
        <AccordionContent>
          Close the panel to keep the existing values.
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  ),
};
export const ExpandableSection: Story = {
  render: () => (
    <Collapsible className="max-w-lg space-y-3">
      <CollapsibleTrigger asChild>
        <Button>Show details</Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="rounded border border-line p-4">
        These are the additional details.
      </CollapsibleContent>
    </Collapsible>
  ),
};
export const AlertStates: Story = {
  render: () => (
    <div className="max-w-lg space-y-4">
      <Alert>
        <AlertTitle>Review required</AlertTitle>
        <AlertDescription>
          Check the changed fields before saving.
        </AlertDescription>
      </Alert>
      <Alert variant="destructive">
        <AlertTitle>Save failed</AlertTitle>
        <AlertDescription>
          Check the connection and retry the action.
        </AlertDescription>
      </Alert>
    </div>
  ),
};
export const LoadingSurface: Story = {
  render: () => (
    <div
      role="status"
      aria-label="Loading settings"
      className="max-w-lg space-y-3"
    >
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-8 w-24" />
      <span className="sr-only">Loading settings</span>
    </div>
  ),
};
export const Separators: Story = {
  render: () => (
    <div className="max-w-lg space-y-3">
      <p>First section</p>
      <Separator />
      <p>Second section</p>
      <div className="flex h-8 items-center gap-4">
        <span>Left</span>
        <Separator orientation="vertical" />
        <span>Right</span>
      </div>
    </div>
  ),
};
export const Scrolling: Story = {
  render: () => (
    <ScrollArea
      role="region"
      aria-label="Available entries"
      className="h-40 max-w-lg rounded border border-line"
    >
      <ul className="space-y-2 p-4">
        {Array.from({ length: 40 }, (_, index) => (
          <li key={index}>Entry {index + 1}</li>
        ))}
      </ul>
    </ScrollArea>
  ),
};
export const Resizing: Story = {
  render: () => (
    <ResizablePanelGroup
      orientation="horizontal"
      className="h-48 max-w-2xl rounded border border-line"
    >
      <ResizablePanel id="first" defaultSize="50%" minSize="20%">
        <div className="flex h-full items-center justify-center">
          First panel
        </div>
      </ResizablePanel>
      <ResizableHandle withHandle aria-label="Resize panels" />
      <ResizablePanel id="second" defaultSize="50%" minSize="20%">
        <div className="flex h-full items-center justify-center">
          Second panel
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  ),
};
const chartConfig = {
  count: { label: "Examples", color: "var(--color-ink)" },
} satisfies ChartConfig;
export const Chart: Story = {
  render: () => (
    <div className="max-w-xl">
      <ChartContainer config={chartConfig} label="Synthetic example counts">
        <BarChart
          accessibilityLayer
          data={[
            { name: "A", count: 12 },
            { name: "B", count: 8 },
          ]}
        >
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" />
          <ChartTooltip content={<ChartTooltipContent />} />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="count" fill="var(--color-count)" />
        </BarChart>
      </ChartContainer>
      <ChartCaption>Synthetic values: A has 12 examples; B has 8.</ChartCaption>
    </div>
  ),
};
function SidebarDemo({ open = true }: { open?: boolean }) {
  return (
    <SidebarProvider
      defaultOpen={open}
      className="min-h-[480px]"
      style={{ minHeight: 480 }}
    >
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <p className="truncate px-2 text-sm font-semibold">
            Example workspace
          </p>
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label="Main pages">
            <SidebarGroup>
              <SidebarGroupLabel>Pages</SidebarGroupLabel>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive tooltip="Overview">
                    <a href="#overview">
                      <span>Overview</span>
                    </a>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild tooltip="Settings">
                    <a href="#settings">
                      <span>Settings</span>
                    </a>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton disabled>
                    Unavailable page
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
          </nav>
        </SidebarContent>
        <SidebarFooter>
          <p className="truncate px-2 text-xs">Example user</p>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex items-center gap-3 border-b border-line p-3">
          <SidebarTrigger />
          <h1 className="text-lg font-semibold">Example page</h1>
        </header>
        <p className="p-4">
          Use the sidebar trigger or keyboard shortcut to change navigation
          width.
        </p>
      </SidebarInset>
    </SidebarProvider>
  );
}
export const SidebarExpanded: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <SidebarDemo />,
};
export const SidebarCollapsed: Story = {
  parameters: { layout: "fullscreen" },
  render: () => <SidebarDemo open={false} />,
};
