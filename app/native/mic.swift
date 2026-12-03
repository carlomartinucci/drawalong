// drawalong-mic: captures one microphone with AVFoundation and writes raw audio to stdout
// (signed 16-bit little-endian, 16 kHz, mono). Exists because ffmpeg's avfoundation input
// silently drops about 11% of the audio from the built-in MacBook microphone.
//   drawalong-mic --list          print the audio input names, one per line
//   drawalong-mic "<name part>"   capture the first input whose name contains it (case-insensitive)
import AVFoundation
import Foundation

func err(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }

func inputs() -> [AVCaptureDevice] {
    AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified).devices
}

let args = Array(CommandLine.arguments.dropFirst())
if args.first == "--list" { for d in inputs() { print(d.localizedName) }; exit(0) }

let want = (args.first ?? "").lowercased()
guard let dev = inputs().first(where: { want.isEmpty || $0.localizedName.lowercased().contains(want) }) else {
    err("no audio input matches \"\(want)\""); exit(2)
}

final class Sink: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let bb = CMSampleBufferGetDataBuffer(sb) else { return }
        let n = CMBlockBufferGetDataLength(bb); if n == 0 { return }
        var buf = [UInt8](repeating: 0, count: n)
        guard CMBlockBufferCopyDataBytes(bb, atOffset: 0, dataLength: n, destination: &buf) == noErr else { return }
        var off = 0
        while off < n {
            let w = buf.withUnsafeBytes { write(1, $0.baseAddress! + off, n - off) }
            if w <= 0 { if errno == EINTR { continue }; exit(0) } // reader gone
            off += w
        }
    }
}

signal(SIGPIPE, SIG_IGN)
let session = AVCaptureSession()
do { session.addInput(try AVCaptureDeviceInput(device: dev)) } catch { err("cannot open \(dev.localizedName): \(error.localizedDescription)"); exit(3) }
let out = AVCaptureAudioDataOutput()
out.audioSettings = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000, AVNumberOfChannelsKey: 1,
                     AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false,
                     AVLinearPCMIsNonInterleaved: false]
let sink = Sink()
out.setSampleBufferDelegate(sink, queue: DispatchQueue(label: "mic"))
guard session.canAddOutput(out) else { err("cannot add audio output"); exit(3) }
session.addOutput(out)
NotificationCenter.default.addObserver(forName: AVCaptureDevice.wasDisconnectedNotification, object: dev, queue: nil) { _ in err("device disconnected"); exit(4) }
NotificationCenter.default.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: nil) { n in err("capture error: \(n.userInfo ?? [:])"); exit(5) }
signal(SIGTERM) { _ in exit(0) }
session.startRunning()
err("capturing: \(dev.localizedName)")
dispatchMain()
