"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type {
  SourceConnectionCreateV2,
  SourceScopeOptionsV2,
  SourceScopeV2,
} from "@/lib/contracts/models";
import { SourceConnectionCreateV2Schema } from "@/lib/contracts/schemas";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { ErrorState } from "@/components/shared/error-state";
import { sourceKindLabels, sourceKinds } from "./source-labels";

const scopeKey = (scope: SourceScopeV2) =>
  JSON.stringify([scope.organizationId, scope.businessUnitId, scope.domain]);

export function SourceForm({
  options,
  currentUserId,
  pending = false,
  error,
  onSave,
  onCancel,
}: {
  options: SourceScopeOptionsV2["items"];
  currentUserId: string;
  pending?: boolean;
  error?: unknown;
  onSave: (source: SourceConnectionCreateV2) => void;
  onCancel: () => void;
}) {
  const available = options.filter((option) => option.canCreate);
  const initial = available[0];
  const preferredOwner = (option: SourceScopeOptionsV2["items"][number]) =>
    option.owners.find((owner) => owner.id === currentUserId)?.id ??
    option.owners[0]?.id ??
    "";
  const form = useForm<SourceConnectionCreateV2>({
    // Generated validators accept unknown input. This supplies RHF's input
    // type without duplicating any canonical field validation.
    resolver: zodResolver(
      z.custom<SourceConnectionCreateV2>().transform((values, context) => {
        const parsed = SourceConnectionCreateV2Schema.safeParse(values);
        if (parsed.success) return parsed.data;
        parsed.error.issues.forEach((issue) =>
          context.addIssue({
            code: "custom",
            path: issue.path,
            message: issue.message,
          }),
        );
        return z.NEVER;
      }),
    ),
    defaultValues: {
      schemaVersion: "2",
      name: "New data source",
      kind: "upload",
      scope: initial?.scope,
      ownerId: initial ? preferredOwner(initial) : "",
      configuration: {},
    },
  });
  const selected = form.watch("scope");
  const selectedOption = selected
    ? available.find((option) => scopeKey(option.scope) === scopeKey(selected))
    : undefined;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onCancel();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add source</DialogTitle>
          <DialogDescription>
            Register a source name, scope and owner. Connector setup and file
            processing are planned.
          </DialogDescription>
        </DialogHeader>
        {Boolean(error) && <ErrorState error={error} />}
        {!initial ? (
          <p role="alert" className="text-sm text-ink-2">
            An administrator must grant source management access and assign an
            active data owner in this scope.
          </p>
        ) : (
          <Form {...form}>
            <form
              className="space-y-4"
              onSubmit={form.handleSubmit((values) => {
                const option = available.find(
                  (item) => scopeKey(item.scope) === scopeKey(values.scope),
                );
                if (
                  !option?.owners.some((owner) => owner.id === values.ownerId)
                ) {
                  form.setError("ownerId", {
                    message: "Choose an active data owner for this scope.",
                  });
                  return;
                }
                onSave({ ...values, configuration: {} });
              })}
            >
              <fieldset disabled={pending} className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Source name</FormLabel>
                      <FormControl>
                        <Input autoComplete="off" maxLength={120} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="kind"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Source type</FormLabel>
                      <FormControl>
                        <Select className="w-full" {...field}>
                          {sourceKinds.map((kind) => (
                            <option key={kind} value={kind}>
                              {sourceKindLabels[kind]}
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="scope"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Scope</FormLabel>
                      <FormControl>
                        <Select
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          className="w-full"
                          value={field.value ? scopeKey(field.value) : ""}
                          onChange={(event) => {
                            const option = available.find(
                              (item) =>
                                scopeKey(item.scope) === event.target.value,
                            );
                            if (!option) return;
                            field.onChange(option.scope);
                            form.setValue("ownerId", preferredOwner(option), {
                              shouldValidate: true,
                            });
                          }}
                        >
                          {available.map((option) => (
                            <option
                              key={scopeKey(option.scope)}
                              value={scopeKey(option.scope)}
                            >
                              {option.organizationName} /{" "}
                              {option.businessUnitName} / {option.scope.domain}
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="ownerId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Data owner</FormLabel>
                      <FormControl>
                        <Select className="w-full" {...field}>
                          {!selectedOption?.owners.length && (
                            <option value="">
                              No active data owner available
                            </option>
                          )}
                          {selectedOption?.owners.map((owner) => (
                            <option key={owner.id} value={owner.id}>
                              {owner.name}
                            </option>
                          ))}
                        </Select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <p className="rounded-md border border-line bg-surface p-3 text-[13px] text-ink-2">
                  This saves metadata only. It does not upload a file, test a
                  connection, discover fields or grant data access. Do not
                  include credentials in the source name.
                </p>
              </fieldset>
              <DialogFooter>
                <Button type="button" disabled={pending} onClick={onCancel}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  disabled={pending || !selectedOption?.owners.length}
                >
                  {pending ? "Registering source…" : "Register source"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
