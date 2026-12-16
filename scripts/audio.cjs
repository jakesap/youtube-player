const { withAppDelegate } = require("expo/config-plugins");
module.exports = (config) =>
  withAppDelegate(config, (result) => {
    const file = result.modResults;
    const marker =
      "return super.application(application, didFinishLaunchingWithOptions: launchOptions)";
    if (!file.contents.includes("AVAudioSession.sharedInstance")) {
      if (!file.contents.includes(marker))
        throw Error("Check AppDelegate launch method");
      file.contents =
        "import AVFoundation\n" +
        file.contents.replace(
          marker,
          "try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)\n    " +
            marker,
        );
    }
    return result;
  });
