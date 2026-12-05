import { ImageResponse } from "next/og";

export const runtime = "edge";

export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#07110f",
          color: "#35d3a1",
          fontSize: 104,
          fontWeight: 800,
          letterSpacing: -7,
          borderRadius: 36,
        }}
      >
        N
      </div>
    ),
    { width: 180, height: 180 }
  );
}
