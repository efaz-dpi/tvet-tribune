exports.handler = async function (event) {
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: "Method Not Allowed" }),
    };
  }

  try {
    const { action, username, password, payload } = JSON.parse(event.body || "{}");

    // ১. Netlify Environment Variables থেকে ইউজার ও GitHub তথ্য নেওয়া
    const adminUsersRaw = process.env.ADMIN_USERS || "";
    const githubToken = process.env.GITHUB_TOKEN;
    const githubRepo = process.env.GITHUB_REPO;

    const validUsers = {};
    adminUsersRaw.split(",").forEach((pair) => {
      const [u, p] = pair.split(":");
      if (u && p) validUsers[u.trim()] = p.trim();
    });

    if (!username || !password || validUsers[username] !== password) {
      return {
        statusCode: 401,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "ইউজারনেম বা পাসওয়ার্ড ভুল হয়েছে!" }),
      };
    }

    if (action === "login") {
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ success: true, user: username }),
      };
    }

    if (!githubToken || !githubRepo) {
      return {
        statusCode: 500,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "Netlify-তে GITHUB_TOKEN বা GITHUB_REPO সেট করা নেই।" }),
      };
    }

    const ghHeaders = {
      Authorization: `Bearer ${githubToken}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    };

    // ২. ছবি থাকলে আগে images/ ফোল্ডারে আপলোড করা
    let uploadedImagePath = "";
    if (payload && payload.imageBase64 && payload.imageName) {
      const cleanBase64 = payload.imageBase64.replace(/^data:image\/\w+;base64,/, "");
      const safeName = `${Date.now()}-${payload.imageName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      uploadedImagePath = `images/${safeName}`;

      const imgRes = await fetch(
        `https://api.github.com/repos/${githubRepo}/contents/${uploadedImagePath}`,
        {
          method: "PUT",
          headers: ghHeaders,
          body: JSON.stringify({
            message: `Upload image ${safeName} by ${username}`,
            content: cleanBase64,
          }),
        }
      );

      if (!imgRes.ok) {
        const errText = await imgRes.text();
        throw new Error(`ছবি আপলোড ব্যর্থ হয়েছে: ${errText}`);
      }
    }

    // ৩. বর্তমান data.json ফাইলটি GitHub থেকে আনা
    const dataUrl = `https://api.github.com/repos/${githubRepo}/contents/data.json`;
    const getRes = await fetch(dataUrl, { headers: ghHeaders });
    if (!getRes.ok) {
      throw new Error("GitHub থেকে data.json ফাইলটি পাওয়া যায়নি।");
    }

    const fileMeta = await getRes.json();
    const decodedJson = Buffer.from(fileMeta.content, "base64").toString("utf8");
    const siteData = JSON.parse(decodedJson);

    if (!Array.isArray(siteData.news)) siteData.news = [];
    if (!Array.isArray(siteData.specialCards)) siteData.specialCards = [];

    // ৪. নতুন সংবাদ বা শুভেচ্ছা কার্ড যোগ করা
    if (action === "publish_news") {
      siteData.news.unshift({
        id: Date.now(),
        title: payload.title,
        cat: payload.cat,
        date: payload.date,
        reporter: payload.reporter,
        image: uploadedImagePath || "",
        details: payload.details,
        link: payload.link || "#",
      });
    } else if (action === "publish_special") {
      siteData.specialCards.unshift({
        id: Date.now(),
        cardType: payload.cardType,
        personName: payload.personName,
        designation: payload.designation,
        photo: uploadedImagePath || "",
        message: payload.message,
        createdAt: new Date().toISOString(),
      });
    } else {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ error: "অজানা অ্যাকশন অনুরোধ।" }),
      };
    }

    // ৫. আপডেটেড data.json পুনরায় GitHub-এ সেভ করা
    const updatedBase64 = Buffer.from(JSON.stringify(siteData, null, 2), "utf8").toString("base64");
    const putRes = await fetch(dataUrl, {
      method: "PUT",
      headers: ghHeaders,
      body: JSON.stringify({
        message: `Publish ${action} by ${username}`,
        content: updatedBase64,
        sha: fileMeta.sha,
      }),
    });

    if (!putRes.ok) {
      const errText = await putRes.text();
      throw new Error(`data.json আপডেট ব্যর্থ হয়েছে: ${errText}`);
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ success: true }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message || "সার্ভার এরর হয়েছে।" }),
    };
  }
};
