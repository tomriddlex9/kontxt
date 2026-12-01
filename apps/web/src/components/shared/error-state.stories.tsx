import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { ErrorState } from "./error-state";
import { ApiError } from "@/lib/api/client";
const meta = {
  title: "Shared/ErrorState",
  component: ErrorState,
  args: {
    error: new ApiError(
      "service_unavailable",
      "Studio is unavailable. Check local services and retry.",
    ),
    retry: () => {},
  },
} satisfies Meta<typeof ErrorState>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ServiceUnavailable: Story = {};
export const PermissionDenied: Story = {
  args: {
    error: new ApiError(
      "forbidden",
      "A Context owner role is required. Contact your administrator.",
    ),
  },
};
