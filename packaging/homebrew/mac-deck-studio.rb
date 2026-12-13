cask "mac-deck-studio" do
  arch arm: "arm64", intel: "x64"

  version "2.4.0"
  sha256 arm:   "03d6fb20ce90f3ec04a0801a3b2647e8cc13f82ae099d49956dd17ccf88459cc",
         intel: "b490cba6aa29c393561187c236024345961dccc7ffc6c5881e22184290b7dd16"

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
