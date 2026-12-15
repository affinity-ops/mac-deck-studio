cask "mac-deck-studio" do
  arch arm: "arm64", intel: "x64"

  version "2.4.1"
  sha256 arm:   "d80fe91f51891f58ada1e599c598d05a45bbd985c465998b6ae9ad45b5a260c8",
         intel: "28c92d068e1865ef0879bafb32ed78e482a16f32188c3fb7fcc31526831877d1"

  url "https://github.com/affinity-ops/mac-deck-studio/releases/download/v#{version}/Mac-Deck-Studio-#{version}-#{arch}.dmg"
  name "Mac Deck Studio"
  desc "Visual macOS Stream Deck studio, Addon Pack engine, CoreMIDI/OBS/HA & Web PWA"
  homepage "https://github.com/affinity-ops/mac-deck-studio"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :big_sur"

  app "Mac Deck Studio.app"

  zap trash: [
    "~/Library/Application Support/Mac Deck Studio",
    "~/Library/Preferences/uk.co.affinitysmartai.macdeckstudio.plist",
  ]
end
