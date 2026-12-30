import React from "react";

export default function Root({ children }: { children: React.ReactNode }) {
  return <>{children}</>; // no-op for now
}
