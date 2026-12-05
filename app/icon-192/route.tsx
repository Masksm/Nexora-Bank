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
          fontSize: 111,
          fontWeight: 800,
          letterSpacing: -8,
          borderRadius: 38,
        }}
      >
        N
      </div>
    ),
    { width: 192, height: 192 }
  );
}
